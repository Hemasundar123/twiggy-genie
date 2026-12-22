import {check,profile,lower,cartView,search,foods,eligible} from './catalogue.mjs'
const bytes=s=>new TextEncoder().encode(s)
const hex=b=>[...new Uint8Array(b)].map(n=>n.toString(16).padStart(2,'0')).join('')
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',bytes(s)))
export const nonce=()=>hex(crypto.getRandomValues(new Uint8Array(24)))
async function derive(password,salt){
 const key=await crypto.subtle.importKey('raw',bytes(password),'PBKDF2',false,['deriveBits'])
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes(salt),iterations:100000},key,256))
}
function matches(a,b){
 let diff=a.length^b.length
 for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i)
 return diff===0
}
export async function issue(db,kind,b){
 const guest=kind==='eval/token',email=guest?null:lower(b.email)
 let id=crypto.randomUUID()
 if(!guest){
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=150,'Enter a valid email.')
  check(typeof b.password==='string'&&b.password.length>=8&&b.password.length<=160,'Use an 8–160 character password.')
 }
 if(kind==='login'){
  const row=await db.prepare('SELECT id,password FROM users WHERE email=?').bind(email).first()
  const [salt,expected]=(row?.password||nonce()+'.'+nonce()).split('.')
  check(matches(await derive(b.password,salt),expected)&&row,'Email or password incorrect.',401)
  id=row.id
 }else{
  const p=profile(b.profile??b),salt=nonce()
  const pw=guest?null:salt+'.'+await derive(b.password,salt)
  const result=await db.prepare('INSERT OR IGNORE INTO users(id,email,password,profile) VALUES(?,?,?,?)')
   .bind(id,email,pw,JSON.stringify(p)).run()
  check(result.meta.changes,'Account already exists.',409)
 }
 const token=nonce()
 await db.prepare('INSERT INTO sessions(digest,user_id,expires) VALUES(?,?,?)')
  .bind(await digest(token),id,Date.now()+(guest?24:168)*3600000).run()
 return {token}
}
function decode(u){
 for(const key of ['profile','cart','pending','context'])u[key]=JSON.parse(u[key])
 return u
}
export async function authenticate(db,req){
 const token=req.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{48})$/i)?.[1]||req.headers.get('x-twiggy-token')
 check(token,'Bearer token required.',401)
 const key=await digest(token)
 const u=await db.prepare('SELECT u.* FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.digest=? AND s.expires>?')
  .bind(key,Date.now()).first()
 check(u,'Invalid or expired token.',401)
 return {db,u:decode(u),key}
}
// Use the same revision condition for both statements in one database transaction.
export async function save({db,u},order=null){
 const q=[]
 if(order)q.push(db.prepare('INSERT INTO orders(id,user_id,receipt,placed) SELECT ?,id,?,? FROM users WHERE id=? AND version=?')
  .bind(order.id,JSON.stringify(order.receipt),order.placed,u.id,u.version))
 q.push(db.prepare('UPDATE users SET profile=?,cart=?,pending=?,context=?,version=version+1 WHERE id=? AND version=?')
  .bind(JSON.stringify(u.profile),JSON.stringify(u.cart),u.pending?JSON.stringify(u.pending):null,JSON.stringify(u.context),u.id,u.version))
 const result=await db.batch(q)
 check(result.every(x=>x.meta.changes===1),'Cart changed. Refresh and try again.',409)
 u.version++
}
export function statusOf(row,now=Date.now()){
 const stages=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED']
 return row.cancelled?'CANCELLED':stages[[10000,25000,50000,75000].filter(ms=>now-row.placed>=ms).length]
}
const receipt=row=>({order_id:row.id,placed:row.placed,status:statusOf(row),...JSON.parse(row.receipt)})
export async function history({db,u}){
 const rows=await db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY placed DESC LIMIT 50').bind(u.id).all()
 return rows.results.map(receipt)
}
export async function track({db,u},id,cancel=false){
 const row=await db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').bind(id,u.id).first()
 check(row,'Order not found.',404)
 if(cancel){
  const now=Date.now()
  const result=await db.prepare('UPDATE orders SET cancelled=? WHERE id=? AND user_id=? AND cancelled IS NULL AND placed>?')
    .bind(now,id,u.id,now-50000).run()
  check(result.meta.changes,'Order is cancelled or too late to cancel.',409)
  row.cancelled=now
 }
 return receipt(row)
}
// An invite can only read eligible menu fields and add a single dish.
export async function group(ctx,action,b){
 const {db,u}=ctx
 if(action==='create'){
  check(u.cart.length,'Choose a dish first.')
  const secret=nonce()
  u.context.group={hash:await digest(secret),until:Date.now()+1800000,restaurant:foods.get(u.cart[0].dish_id).restaurant_id}
  u.pending=null
  await save(ctx)
  return {invite:u.id+'.'+secret,expires:u.context.group.until}
 }
 if(action==='stop'){delete u.context.group;await save(ctx);return {ok:true}}
 check(['menu','add'].includes(action)&&typeof b.invite==='string','Invalid invite.')
 const [id,secret]=b.invite.split('.')
 check(secret?.length===48,'Invalid invite.')
 const owner=await db.prepare('SELECT id,profile,cart,pending,context,version FROM users WHERE id=?').bind(id).first()
 check(owner,'Link inactive.',404)
 const g=decode(owner).context.group
 check(g&&g.until>Date.now()&&g.hash===await digest(secret),'Link expired or revoked.',410)
 check(owner.profile.city===u.profile.city,'Choose '+owner.profile.city+' in preferences and reopen the invitation.')
 const r=search(owner.profile,{},g.restaurant)[0]
 check(r.is_open,'The restaurant is closed.')
 const menu=r.menu.filter(d=>eligible(u.profile,d)&&d.price<=u.profile.budget)
 if(action==='add'){
  check(menu.some(d=>d.id===b.dish_id),'Dish unavailable for this group.')
  const line=owner.cart.find(x=>x.dish_id===b.dish_id)
  if(line)line.quantity++
  else owner.cart.push({dish_id:b.dish_id,quantity:1})
  cartView(owner.profile,owner.cart)
  owner.pending=null
  await save({db,u:owner})
  return {ok:true}
 }
 return {restaurant:r.name,dishes:menu.map(({id,name,price,allergens,veg_type})=>({id,name,price,allergens,veg_type}))}
}
