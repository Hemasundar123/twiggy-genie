import {check,cartView,search,diets} from './catalogue.mjs'
import {save,nonce,track} from './store.mjs'

const str={type:'string'},bool={type:'boolean'},num={type:'number'}
const count={type:'integer',minimum:0}
const array=items=>({type:'array',items})
const nullable=type=>({type:[type,'null']})
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false})
const dish=object({id:str,name:str,restaurant_id:str,restaurant_name:str,price:count,prep_minutes:count,
 eta_minutes:count,veg_type:str,jain_friendly:bool,spice_level:count,allergens:array(str),rating:num,
 distance_km:num,travel_minutes:count,cuisine:str})
const restaurant=object({id:str,name:str,restaurant_id:str,city:str,cuisine:str,rating:num,is_open:bool,price_band:count,
 lat:num,lng:num,open_hours:str,min_price:nullable('integer'),eta_minutes:nullable('integer'),matching_dishes:array(dish)})
const cart={items:array(object({...dish.properties,dish_id:str,quantity:count,subtotal:count})),total:count,
 budget:count,restaurant_id:nullable('string'),restaurant_name:nullable('string'),eta_minutes:count,requires_extra_confirmation:bool}
const order=object({...cart,order_id:str,placed:count,status:str,address:str,city:str})
const filters={city:str,query:str,q:str,cuisine:str,diet:{...str,enum:diets},veg:bool,veg_only:bool,
 min_price:count,max_price:count,min_rating:num,max_eta:count,max_eta_minutes:count,min_spice:count,max_spice:count,
 exclude_allergens:array(str),open_only:bool}
const rid={...str,pattern:'^R[0-9]{3}$'},did={...str,pattern:'^D[0-9]{4}$'}
const tool=(name,description,inputs,required,outputSchema)=>({name,description,inputSchema:object(inputs,required),outputSchema})
export const tools=[
 tool('search_restaurants','Search eligible food in your city. Prices in INR. Use get_menu for all matches.',filters,[],object({restaurants:array(restaurant)})),
 tool('get_menu','List eligible dishes and ETA. Closed restaurants cannot take orders.',{restaurant_id:rid,...filters},['restaurant_id'],
  object({restaurant_id:str,name:str,is_open:bool,dishes:array(dish)})),
 tool('add_to_cart','Add quantity (default one). Use mode set for exact quantity, zero to remove. One restaurant per cart.',
  {dish_id:did,quantity:{...count,maximum:99},restaurant_id:rid,mode:{...str,enum:['add','set']}},['dish_id'],object(cart)),
 tool('view_cart','Read your cart and total.',{},[],object(cart)),
 tool('preview_order','Show the cart and wait for yes. Above ₹2,000 call again with prior_confirmation_id after first yes and obtain a second yes.',
  {prior_confirmation_id:str},[],object({...cart,address:str,confirmation_id:str,expires_at:count,confirmation_step:count,confirmation_prompt:str})),
 tool('place_order','Only after explicit consent. Supply the current preview ID. Above ₹2,000 use the second preview.',{confirmation_id:str},['confirmation_id'],order),
 tool('track_order','Read your order status.',{order_id:str},['order_id'],order),
 tool('cancel_order','Cancel before dispatch.',{order_id:str},['order_id'],order)
]
export function validate(schema,value,path='input'){
 const match=t=>t==='null'?value===null:t==='integer'?Number.isSafeInteger(value):
  t==='array'?Array.isArray(value):t==='object'?value!==null&&typeof value==='object'&&!Array.isArray(value):
  typeof value===t&&(t!=='number'||Number.isFinite(value))
 check([schema.type].flat().some(match),'Invalid '+path)
 if(value===null)return
 if(typeof value==='object'&&!Array.isArray(value)){
  for(const key of schema.required??[])check(Object.hasOwn(value,key),'Missing '+path+'.'+key)
  for(const [key,x] of Object.entries(value)){
   check(Object.hasOwn(schema.properties,key),'Unknown field '+path+'.'+key)
   validate(schema.properties[key],x,path+'.'+key)
  }
 }
 if(Array.isArray(value))for(const x of value)validate(schema.items,x,path+'[]')
 if(schema.pattern)check(new RegExp(schema.pattern).test(value),'Invalid '+path)
 if(schema.enum)check(schema.enum.includes(value),'Invalid '+path)
 if(typeof value==='number')check(value>=(schema.minimum??-Infinity)&&value<=(schema.maximum??Infinity),'Out of range '+path)
}
function valid(u,id){
 const p=u.pending
 check(p&&p.id===id&&p.expires>Date.now()&&p.snapshot===JSON.stringify([u.cart,u.profile]),
  'Preview expired, changed or invalid. Preview again.',409)
}
async function run(ctx,name,a){
 const {u}=ctx
 switch(name){
  case 'search_restaurants':return {restaurants:search(u.profile,a).map(({menu,...r})=>({...r,matching_dishes:menu.slice(0,3)}))}
  case 'get_menu':{
   const r=search(u.profile,a,a.restaurant_id)[0]
   check(r,'No restaurant matches these filters.',404)
   return {restaurant_id:r.id,name:r.name,is_open:r.is_open,dishes:r.menu}
  }
  case 'view_cart':return cartView(u.profile,u.cart)
  case 'add_to_cart':{
   const lines=new Map(u.cart.map(x=>[x.dish_id,x.quantity])),qty=a.quantity??1
   if(!qty){check(lines.has(a.dish_id),'Item not in cart.');lines.delete(a.dish_id)}
   else lines.set(a.dish_id,(a.mode==='set'?0:lines.get(a.dish_id)??0)+qty)
   const fresh=[...lines].map(([dish_id,quantity])=>({dish_id,quantity}))
   const view=cartView(u.profile,fresh)
   check(!a.restaurant_id||a.restaurant_id===view.restaurant_id||!fresh.length,'Restaurant mismatch.')
   u.cart=fresh;u.pending=null
   const g=u.context.group
   u.context=g?.restaurant===view.restaurant_id?{group:g}:{}
   await save(ctx)
   return view
  }
  case 'preview_order':{
   const view=cartView(u.profile,u.cart)
   check(view.items.length,'Your cart is empty.')
   let step=1
   if(a.prior_confirmation_id){
    valid(u,a.prior_confirmation_id)
    check(view.requires_extra_confirmation&&u.pending.step===1,'Extra confirmation unavailable.')
    step=2
   }
   const id=nonce(),expires=Date.now()+300000
   u.pending={id,expires,step,snapshot:JSON.stringify([u.cart,u.profile])}
   await save(ctx)
   return {...view,address:u.profile.address,confirmation_id:id,expires_at:expires,confirmation_step:step,
    confirmation_prompt:view.requires_extra_confirmation&&step===1?'Confirm this high-value cart, then review once more.':'Place this order?'}
  }
  case 'place_order':{
   valid(u,a.confirmation_id)
   const view=cartView(u.profile,u.cart)
   check(!view.requires_extra_confirmation||u.pending.step===2,'A second confirmation is required above ₹2,000.',409)
   const order={id:'TG-'+nonce().slice(0,12).toUpperCase(),placed:Date.now(),receipt:{...view,address:u.profile.address,city:u.profile.city}}
   u.cart=[];u.pending=null;u.context={}
   await save(ctx,order)
   return {order_id:order.id,placed:order.placed,status:'PLACED',...order.receipt}
  }
  case 'track_order':case 'cancel_order':return track(ctx,a.order_id,name==='cancel_order')
 }
}
export async function call(ctx,name,args={}){
 const spec=tools.find(t=>t.name===name)
 check(spec,'Unknown tool.',404)
 validate(spec.inputSchema,args)
 const out=await run(ctx,name,args)
 validate(spec.outputSchema,out,'output')
 return out
}
export async function rpc(ctx,msg){
 const {id,method,params={}}=msg
 const result=value=>Response.json({jsonrpc:'2.0',id,result:value})
 const error=(code,message)=>Response.json({jsonrpc:'2.0',id:id??null,error:{code,message}})
 if(msg.jsonrpc!=='2.0'||typeof method!=='string')return error(-32600,'Invalid Request')
 if(id===undefined)return new Response(null,{status:202})
 if(method==='server/discover')return result({supportedVersions:['2026-07-28'],capabilities:{tools:{}}})
 if(method==='initialize'){
  const v=params.protocolVersion
  return result({protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25','2026-07-28'].includes(v)?v:'2025-11-25',
   capabilities:{tools:{listChanged:false}},serverInfo:{name:'twiggy-genie',version:'1.0.0'}})
 }
 if(method==='ping')return result({})
 if(method==='tools/list')return result({tools})
 if(method!=='tools/call')return error(-32601,'Method not found')
 try{
  const data=await call(ctx,params.name,params.arguments)
  return result({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data,isError:false})
 }catch(e){
  if(!e.status)throw e
  return result({content:[{type:'text',text:e.message}],isError:true})
 }
}
