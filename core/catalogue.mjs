import raw from '../data/restaurants.json' with {type:'json'}
import dishes from '../data/dishes.json' with {type:'json'}
// Never expose untrusted restaurant prose to a user, tool or model.
export const venues=new Map(raw.map(({id,name,city,cuisine,lat,lng,rating,open_hours,is_open,price_band})=>
 [id,{id,name,city,cuisine,lat,lng,rating,open_hours,is_open,price_band}]))
export const foods=new Map(dishes.map(d=>[d.id,d]))
const menus=new Map([...venues.keys()].map(id=>[id,dishes.filter(d=>d.restaurant_id===id)]))
export const cities={Bengaluru:[12.9716,77.5946],Mumbai:[19.076,72.8777],Delhi:[28.6139,77.209],Hyderabad:[17.385,78.4867],Chennai:[13.0827,80.2707],Pune:[18.5204,73.8567]}
export const allergens=['peanut','tree_nut','dairy','egg','gluten','shellfish','soy']
export const diets=['veg','jain','eggetarian','nonveg']
export const lower=s=>String(s??'').trim().toLowerCase()
export function check(ok,message,status=400){if(!ok)throw Object.assign(new Error(message),{status})}
function tags(list){
 check(Array.isArray(list),'Allergens must be a list.')
 return [...new Set(list.map(x=>{
  const key=lower(x).replace(/[ -]/g,'_').replace(/s$/,'')
  const tag=({treenut:'tree_nut',groundnut:'peanut',milk:'dairy',soya:'soy'})[key]||key
  check(allergens.includes(tag),'Unknown allergen.')
  return tag
 }))]
}
export function profile(p){
 const city=Object.keys(cities).find(c=>lower(c)===lower(p.city??'Bengaluru'))
 check(city,'Unsupported city.')
 const diet=lower(p.diet??'veg').replace('-',''),budget=p.budget??500
 check(diets.includes(diet),'Invalid diet.')
 check(Number.isSafeInteger(budget)&&budget>=0&&budget<=100000,'Choose a budget up to ₹100,000.')
 const address=String(p.address||'').trim()||city+' city centre'
 check(address.length<=160,'Address too long.')
 const [lat,lng]=p.lat==null&&p.lng==null?cities[city]:[p.lat,p.lng]
 check(Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180,'Invalid delivery coordinates.')
 return {city,diet,budget,address,lat,lng,allergens:tags(p.allergens??[])}
}
function allowed(d,diet){
 if(diet==='jain')return d.veg_type==='veg'&&d.jain_friendly
 if(diet==='eggetarian')return d.veg_type!=='nonveg'
 return diet==='nonveg'||d.veg_type==='veg'
}
export const eligible=(p,d)=>allowed(d,p.diet)&&!d.allergens.some(a=>p.allergens.includes(a))
function details(d,p){
 const r=venues.get(d.restaurant_id),rad=Math.PI/180
 const a=Math.sin((r.lat-p.lat)*rad/2)**2+Math.cos(p.lat*rad)*Math.cos(r.lat*rad)*Math.sin((r.lng-p.lng)*rad/2)**2
 const km=12742*Math.asin(Math.sqrt(Math.min(1,a))),travel=Math.ceil(km*2.5)
 return {...d,restaurant_name:r.name,cuisine:r.cuisine,distance_km:+km.toFixed(2),travel_minutes:travel,eta_minutes:d.prep_minutes+travel}
}
export function search(p,f={},id=null){
 if(id)check(venues.get(id)?.city===p.city,'Restaurant unavailable in your city.',404)
 check(!f.city||lower(f.city)===lower(p.city),'Update your delivery city first.')
 const excluded=tags(f.exclude_allergens??[]),results=[]
 for(const r of venues.values()){
  if(r.city!==p.city||(id&&r.id!==id)||(!id&&!r.is_open&&f.open_only!==false))continue
  if(f.cuisine&&!lower(r.cuisine).includes(lower(f.cuisine))||r.rating<(f.min_rating??0))continue
  const q=lower(f.query??f.q),all=lower(r.name+' '+r.cuisine+' '+r.id).includes(q)
  const menu=menus.get(r.id).filter(d=>eligible(p,d)&&(!f.diet||allowed(d,f.diet))&&
   (!(f.veg||f.veg_only)||d.veg_type==='veg')&&
   d.price<=Math.min(p.budget,f.max_price??Infinity)&&d.price>=(f.min_price??0)&&
   d.spice_level>=(f.min_spice??0)&&d.spice_level<=(f.max_spice??5)&&
   !d.allergens.some(a=>excluded.includes(a))&&(all||lower(d.name+' '+d.id).includes(q)))
   .map(d=>details(d,p)).filter(d=>d.eta_minutes<=(f.max_eta_minutes??f.max_eta??Infinity))
   .sort((a,b)=>b.rating-a.rating||a.price-b.price)
  if(menu.length||id)results.push({...r,restaurant_id:r.id,menu,
    min_price:menu.length?Math.min(...menu.map(d=>d.price)):null,
    eta_minutes:menu.length?Math.min(...menu.map(d=>d.eta_minutes)):null})
 }
 return results.sort((a,b)=>b.rating-a.rating||a.eta_minutes-b.eta_minutes)
}
export function cartView(p,lines){
 let total=0,eta=0,restaurant
 const items=lines.map(({dish_id,quantity})=>{
  const d=foods.get(dish_id)
  check(d,'Dish not found.',404)
  const r=venues.get(d.restaurant_id)
  check(r.is_open,'Restaurant is closed.',409)
  check(r.city===p.city,'Outside your delivery city.')
  check(!restaurant||restaurant.id===r.id,'Your cart holds one restaurant at a time. Clear it before switching.',409)
  check(allowed(d,p.diet),'This dish conflicts with your diet.',409)
  check(eligible(p,d),'This dish contains an excluded allergen.',409)
  check(Number.isInteger(quantity)&&quantity>0&&quantity<=99,'Choose a quantity from 1 to 99.')
  restaurant=r
  const row=details(d,p)
  total+=d.price*quantity
  eta=Math.max(eta,row.eta_minutes)
  return {...row,dish_id,quantity,subtotal:d.price*quantity}
 })
 check(total<=p.budget,'₹'+total+' exceeds your ₹'+p.budget+' budget. Lower the quantity or edit preferences.',409)
 return {items,total,budget:p.budget,eta_minutes:eta,restaurant_id:restaurant?.id??null,
  restaurant_name:restaurant?.name??null,requires_extra_confirmation:total>2000}
}
