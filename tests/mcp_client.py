"""Exercise the HTTP contract using the official Python MCP SDK."""
import asyncio
import os
import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

BASE = os.getenv("BASE_URL", "http://127.0.0.1:3000").rstrip("/")


async def run():
    local = BASE.startswith(("http://127.0.0.1:", "http://localhost:"))
    async with httpx.AsyncClient(timeout=20.0, trust_env=not local) as http:
        issued = await http.post(BASE + "/api/eval/token", json={
            "city": "Bengaluru", "diet": "veg", "allergens": ["peanut"], "budget": 500
        })
        token = issued.raise_for_status().json()["token"]
        http.headers["Authorization"] = "Bearer " + token
        async with streamable_http_client(BASE + "/mcp", http_client=http) as (read, write, _):
            async with ClientSession(read, write) as session:
                info = await session.initialize()
                tools = (await session.list_tools()).tools
                assert len(tools) == 8 and all(t.inputSchema and t.outputSchema for t in tools)
                print(info.serverInfo.name, info.protocolVersion, [t.name for t in tools])

                async def tool(name, **kwargs):
                    result = await session.call_tool(name, kwargs)
                    assert not result.isError, result.content
                    return result.structuredContent

                found = await tool("search_restaurants", cuisine="South Indian", max_price=400)
                assert found["restaurants"]
                menu = await tool("get_menu", restaurant_id="R001")
                assert any(d["id"] == "D0001" for d in menu["dishes"])
                assert (await session.call_tool("add_to_cart", {"dish_id": "D0010"})).isError
                await tool("add_to_cart", dish_id="D0001", quantity=1)
                assert (await tool("view_cart"))["total"] == 343
                assert (await session.call_tool("place_order", {})).isError
                preview = await tool("preview_order")
                # Consent for this simulated test fixture only.
                placed = await tool("place_order", confirmation_id=preview["confirmation_id"])
                tracked = await tool("track_order", order_id=placed["order_id"])
                assert tracked["total"] == 343
                assert (await tool("cancel_order", order_id=placed["order_id"]))["status"] == "CANCELLED"
                print("PASS - 8 tools, structured output, allergen and confirmation checks")


if __name__ == "__main__":
    asyncio.run(run())
