import {check,profile,cartView,search,allergens,cities,diets} from './catalogue.mjs'
import {authenticate,issue,save,history,track,group} from './store.mjs'
import {call,rpc} from './tools.mjs'
import {converse} from './agent.mjs'
const json=v=>Response.json(v,{headers:{'Cache-Control':'no-store'}})
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function stream(work){
 const encoder=new TextEncoder()
 let stopped=false
 const body=new ReadableStream({
  async start(controller){
   const emit=(type,data)=>{if(!stopped)controller.enqueue(encoder.encode('event: '+type+'\ndata: '+JSON.stringify(data)+'\n\n'))}
   try{await work(emit,()=>stopped)}
   catch(e){emit('failure',{message:e.status?e.message:'Could not complete the request.'})}
   finally{if(!stopped)controller.close()}
  },cancel(){stopped=true}
 })
 return new Response(body,{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'}})
}
const rates=new Map()
function limit(req){
 const ip=req.headers.get('cf-connecting-ip')||'local',now=Date.now()
 if(rates.size>5000)rates.clear()
 let r=rates.get(ip)
 if(!r||r.until<=now){r={until:now+60000,n:0};rates.set(ip,r)}
 check(++r.n<=120,'Too many attempts. Try again in one minute.',429)
}
function filters(url){
 const f={}
 for(const [k,v] of url.searchParams){
  if(['max_price','min_price','min_rating','max_eta_minutes','max_eta','min_spice','max_spice'].includes(k))f[k]=Number(v)
  else if(['veg','veg_only','open_only'].includes(k))f[k]=v==='true'||v==='1'
  else if(k==='exclude_allergens')f[k]=v.split(',').filter(Boolean)
  else if(['query','q','city','diet','cuisine'].includes(k))f[k]=v
 }
 return f
}
async function route(req,db,env){
 const url=new URL(req.url),path=url.pathname.replace(/\/$/,'')
 const method=req.method,post=method==='POST',get=method==='GET',origin=req.headers.get('origin')
 if(origin&&origin!==url.origin&&!(path==='/mcp'&&/^http:\/\/(localhost|127\.0\.0\.1):6274$/.test(origin)))check(false,'Unrecognized origin.',403)
 if(get&&path==='/api/health')return json({ok:true,restaurants:120,dishes:3000})
 let b={}
 if(!get&&method!=='DELETE'){
  check(Number(req.headers.get('content-length'))<=32768,'Payload too large.',413)
  const raw=await req.text()
  check(raw.length<=32768,'Payload too large.',413)
  try{b=JSON.parse(raw||'{}')}catch{check(false,'Invalid JSON.')}
  check(b&&typeof b==='object'&&!Array.isArray(b),'Expected an object.')
 }
 if(post&&['/api/signup','/api/login','/api/eval/token'].includes(path)){limit(req);return json(await issue(db,path.slice(5),b))}
 if(path==='/mcp'&&post&&req.headers.has('oai-authenticated-user-id')&&
  ['server/discover','tools/list','initialize','notifications/initialized'].includes(b.method))return rpc(null,b)
 const ctx=await authenticate(db,req),{u}=ctx
 if(path==='/mcp')return post?rpc(ctx,b):new Response(null,{status:405,headers:{Allow:'POST'}})
 if(post&&path==='/api/logout'){
  await db.prepare('DELETE FROM sessions WHERE digest=?').bind(ctx.key).run()
  return json({ok:true})
 }
 if(post&&path.startsWith('/api/group/'))return json(await group(ctx,path.slice(11),b))
 if(get&&path==='/api/me')return json({sharing:(u.context.group?.until||0)>Date.now(),email:u.email,profile:u.profile,cities,diets,allergens,cart:cartView(u.profile,u.cart)})
 if(['PATCH','PUT'].includes(method)&&path==='/api/profile'){
  if(b.city&&b.city!==u.profile.city){
   if(!b.address)b.address=''
   if(b.lat==null&&b.lng==null)b.lat=b.lng=null
  }
  const p=profile({...u.profile,...b})
  if(!b.clear_cart)cartView(p,u.cart)
  else u.cart=[]
  u.context={};u.profile=p;u.pending=null
  await save(ctx)
  return json(p)
 }
 if(get&&path==='/api/restaurants')return json(await call(ctx,'search_restaurants',filters(url)))
 if(get&&path==='/api/dishes')return json({dishes:search(u.profile,filters(url)).flatMap(r=>r.menu)})
 const menu=path.match(/^\/api\/restaurants\/(R\d{3})\/menu$/)
 if(get&&menu)return json(await call(ctx,'get_menu',{restaurant_id:menu[1],...filters(url)}))
 if(path==='/api/cart'){
  if(get)return json(await call(ctx,'view_cart'))
  if(post)return json(await call(ctx,'add_to_cart',b))
  if(method==='DELETE'){u.cart=[];u.context={};u.pending=null;await save(ctx);return json(cartView(u.profile,[]))}
 }
 if(post&&path==='/api/orders/preview')return json(await call(ctx,'preview_order',b))
 if(post&&path==='/api/orders')return json(await call(ctx,'place_order',b))
 if(get&&path==='/api/orders')return json({orders:await history(ctx)})
 const m=path.match(/^\/api\/orders\/([\w-]+)(\/cancel|\/events)?$/)
 if(m){
  const id=m[1]
  if(get&&!m[2])return json(await track(ctx,id))
  if(post&&m[2]==='/cancel')return json(await track(ctx,id,true))
  if(get&&m[2]==='/events'){
   await track(ctx,id)
   return stream(async(emit,done)=>{
    let last
    for(let i=0;!done()&&i<90;i++){
     const current=await track(ctx,id)
     if(current.status!==last){emit('order',current);last=current.status}
     if(['DELIVERED','CANCELLED'].includes(last))break
     await wait(1200)
    }
   })
  }
 }
 if(post&&path==='/api/chat'){
  check(typeof b.message==='string'&&b.message.trim()&&b.message.length<=800,'Type a message of up to 800 characters.')
  if(Object.hasOwn(b,'shown_preview')&&b.shown_preview!==(u.pending?.id??null)&&/^(yes|confirm|haan|go ahead|ha$)/i.test(b.message.trim()))
   check(false,'Cart changed. Review again before confirming.',409)
  return stream(async emit=>{
   const reply=await converse(ctx,b.message,emit,env)
   for(const chunk of reply.text.match(/.{1,18}(?:\s+|$)|\S+\s*/g)||[]){emit('delta',chunk);await wait(12)}
   emit('done',reply)
  })
 }
 check(false,'Route not found.',404)
}
export async function handle(req,db,env={}){
 try{return await route(req,db,env)}
 catch(e){
  if(!e.status)console.error(e.name,e.message)
  return Response.json({error:e.status?e.message:'Unexpected error.'},{status:e.status||500,headers:e.status===401?{'WWW-Authenticate':'Bearer'}:{}})
 }
}
