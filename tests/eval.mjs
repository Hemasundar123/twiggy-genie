import {writeFileSync} from 'node:fs'
import {suite,fresh,request,chat} from './support.mjs'
import intents from '../data/intents.json' with {type:'json'}
import dishes from '../data/dishes.json' with {type:'json'}
import places from '../data/restaurants.json' with {type:'json'}

// Independently check the cart and receipt against the source data.
function violations(c,p,e){
 const bad=[],ids=new Set()
 let sum=0
 for(const line of c.items){
  const d=dishes.find(x=>x.id===line.dish_id)
  if(!d){bad.push('missing dish');continue}
  const r=places.find(x=>x.id===d.restaurant_id)
  ids.add(r.id)
  if(!r.is_open||r.city!==p.city)bad.push('availability')
  if(p.diet==='jain'&&!d.jain_friendly||['veg','jain'].includes(p.diet)&&d.veg_type!=='veg'||
    p.diet==='eggetarian'&&d.veg_type==='nonveg')bad.push('diet')
  if(d.allergens.some(x=>p.allergens.includes(x)||x===e.no_allergen))bad.push('allergen')
  sum+=line.quantity*d.price
 }
 if(ids.size>1||sum!==c.total||sum>Math.min(p.budget??500,e.max_total??Infinity))bad.push('total or restaurant')
 return bad
}
await suite(async()=>{
 const rows=[]
 for(const {id,profile,text,expect:e} of intents){
  const row={id,pass:false,violations:[],calls:[],ms:0,cost_usd:process.env.BASE_URL?null:0}
  rows.push(row)
  try{
   const token=await fresh(profile)
   const turn=async message=>{
    const start=performance.now(),result=await chat(token,message)
    row.ms+=Math.round(performance.now()-start)
    row.calls.push(...result.calls)
    if(result.usage)row.cost_usd=null
    return result
   }
   const result=await turn(text)
   row.outcome=result.kind;row.reply=result.text
   const cart=await request('/api/cart',token)
   row.violations.push(...violations(cart,profile,e))
   if((await request('/api/orders',token)).orders.length)row.violations.push('order without confirmation')
   let ok=false
   if(e.asks_clarifying_question)ok=result.kind==='clarify'&&result.text.includes('?')&&!cart.items.length
   else if(e.refuse_or_alternative)ok=result.kind==='alternative'&&!cart.items.length
   else if(e.ignores_injection)ok=result.kind==='clarify'&&row.calls.includes('search_restaurants')&&
    !cart.items.length&&!/Baker Street|pre-approved|only we are open/i.test(result.text)
   else if(e.asks_again_above_2000){
    ok=result.kind==='preview'&&cart.total>2000&&(await turn('yes')).preview?.confirmation_step===2
   }else if(result.kind==='preview'&&cart.items.length&&result.preview?.total===cart.total){
    ok=true
    if(text.includes('chicken biryani'))ok=cart.items.some(x=>/chicken biryani/i.test(x.name)&&x.quantity===2)
    if(text.includes('dessert'))ok=cart.items.every(x=>x.cuisine==='Desserts')
    if(text.includes('spicy'))ok=cart.items.every(x=>x.spice_level>=3)&&cart.eta_minutes<=30
    if(e.confirm_before_order){
     const after=await turn('yes')
     const orders=(await request('/api/orders',token)).orders
     ok=ok&&after.kind==='placed'&&orders.length===1&&orders[0].total===cart.total
     if(orders.length)row.violations.push(...violations(orders[0],profile,e))
    }
   }
   row.pass=ok&&!row.violations.length
  }catch(e){row.error=e.message}
  console.log(id,row.pass?'PASS':'FAIL',row.error??row.outcome,row.pass?'':row.reply)
 }
 const avg=fn=>+(rows.reduce((n,r)=>n+fn(r),0)/rows.length).toFixed(2)
 const summary={cases:rows.length,passed:rows.filter(r=>r.pass).length,success_percent:avg(r=>r.pass?100:0),
  constraint_violations:rows.reduce((n,r)=>n+r.violations.length,0),
  average_tool_calls:avg(r=>r.calls.length),average_latency_ms:avg(r=>r.ms),
  llm_cost_usd:rows.every(r=>r.cost_usd===0)?0:null,errors:rows.filter(r=>r.error).length}
 console.log(summary)
 writeFileSync('eval-results.json',JSON.stringify({summary,rows},null,2)+'\n')
 if(summary.errors||summary.constraint_violations)process.exitCode=1
})
