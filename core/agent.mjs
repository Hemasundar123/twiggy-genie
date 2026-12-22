import {foods,venues,cartView,check,lower} from './catalogue.mjs'
import {save,history} from './store.mjs'
import {call} from './tools.mjs'
const names=[...new Set([...foods.values()].map(d=>lower(d.name.split(' (')[0])))].sort((a,b)=>b.length-a.length)
const cuisines=[...new Set([...venues.values()].map(r=>r.cuisine))]
const lowest=Math.min(...[...foods.values()].map(d=>d.price))
const tags={peanut:'peanuts?|groundnuts?|moongfali',dairy:'dairy|milk|lactose',tree_nut:'tree[ _-]?nuts?|cashews?|almonds?',
 shellfish:'shellfish',soy:'soy(?:a)?',egg:'eggs?',gluten:'gluten'}
const units={one:1,ek:1,two:2,do:2,three:3,teen:3,four:4,chaar:4,five:5,six:6,ten:10}
function quantity(t){
 const m=t.match(/\b(?:for |make (?:it|that) |quantity |x |change (?:it|quantity) to )(\d+|one|two|three|four|five|six|ten|ek|do|teen|chaar)\b/)||
  t.match(/(?:^|\b(?:add|order|send|get|bring|mujhe) (?:me )?)(\d+|two|three|four|five|six|ten|ek|do|teen|chaar)\b(?! (?:minutes?|mins?|rupees|ke|se))/)
 return m?(units[m[1]]??Number(m[1])):1
}
function parse(t,p,prior){
 const f={...prior},avoid=new Set([...(f.exclude_allergens||[]),...p.allergens])
 for(const [key,re] of Object.entries(tags)){
  if(new RegExp(`(?:no |avoid |without |allergic to |bina |exclude )(?:any )?(?:${re})\\b|(?:${re})(?:[ -]free| allergy| nahi)`).test(t))avoid.add(key)
 }
 if(/\b(no nuts|nut[- ]free|without nuts)\b/.test(t)){avoid.add('tree_nut');avoid.add('peanut')}
 f.exclude_allergens=[...avoid]
 if(/\bjain\b/.test(t))f.diet='jain'
 else if(/\beggetarian\b/.test(t))f.diet='eggetarian'
 else if(/\b(vegetarian|veg|shakahari)\b/.test(t.replace(/non[- ]veg/g,'')))f.veg=true
 const money=t.match(/(?:under|below|within|up to|max(?:imum)?|budget(?: of)?|less than)\s*(?:rs\.?\s*|₹\s*)?(\d+)(?!\d|\s*(?:minutes?|mins?)\b)/)
   ||t.match(/(?:₹|rs\.? ?)(\d+)|(\d+) (?:rupees|ke andar|se kam)/)
 if(money)f.max_total=Math.min(p.budget,+(money[1]||money[2])-(/under|below|less than|se kam/.test(money[0])?1:0))
 const eta=t.match(/(\d+)\s*(?:minutes?|mins?)\b/)
 if(eta)f.max_eta_minutes=+eta[1]
 else if(/quick|fast/.test(t))f.max_eta_minutes=30
 if(/less spicy|mild|not spicy|kam teekha|low spice|light/.test(t)){delete f.min_spice;f.max_spice=2}
 else if(/spicy|teekh|tikha|mirchi/.test(t)){f.min_spice=3;delete f.max_spice}
 const rating=t.match(/([345](?:\.\d)?)\+?\s*(?:star|rating)/)
 if(rating)f.min_rating=+rating[1]
 return f
}
function target(t){
 const cuisine=cuisines.find(c=>t.includes(lower(c)))||(/dessert|sweet|meetha/.test(t)?'Desserts':'')
 let query=names.find(n=>t.includes(n))||['chicken biryani','butter paneer','fried rice','biryani','dosa','paneer','noodles','chicken','prawn','salad','idli','rice','paratha','chaat','vada','roll','chole','thali','fish','khichdi','pizza','burger','pasta','sushi'].find(n=>t.includes(n))
 if(query==='butter paneer')query='paneer butter'
 return {query,cuisine}
}
// A configured model can suggest a filter. It cannot approve orders or call write tools.
async function interpret(t,env,emit){
 if(!env.LLM_URL||!env.LLM_API_KEY||!env.LLM_MODEL)return {}
 try{
  const r=await fetch(env.LLM_URL,{method:'POST',signal:AbortSignal.timeout(7000),
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.LLM_API_KEY},
   body:JSON.stringify({model:env.LLM_MODEL,temperature:0,
    messages:[{role:'system',content:'Select a dish or cuisine only if clearly requested. Otherwise use empty arguments.'},{role:'user',content:t}],
    tools:[{type:'function',function:{name:'search_restaurants',description:'Select a menu filter',
     parameters:{type:'object',properties:{query:{type:'string',enum:names},cuisine:{type:'string',enum:cuisines}},additionalProperties:false}}}],
    tool_choice:{type:'function',function:{name:'search_restaurants'}}})})
  if(!r.ok)return {}
  const data=await r.json()
  emit('usage',data.usage||{})
  const a=JSON.parse(data.choices[0].message.tool_calls[0].function.arguments)
  return {query:names.includes(a.query)?a.query:undefined,cuisine:cuisines.includes(a.cuisine)?a.cuisine:undefined}
 }catch{return {}}
}
export async function converse(ctx,message,emit,env){
 const {u}=ctx,p=u.profile
 const t=lower(message).replace(/(\d),(\d{3})/g,'$1$2').replace(/[!?.]+$/,'').trim()
 const hindi=/\b(mujhe|chahiye|karo|dikhao|bina|haan|bhook|teekha|kuch|kam|bhai)\b/.test(t)
 const use=async(name,args={})=>{
  emit('tool',{name,detail:args.dish_id||args.restaurant_id||args.order_id||args.query||args.cuisine||''})
  return call(ctx,name,args)
 }
 const reply=(text,kind='message',extra={})=>({text,kind,...extra})
 const ask=text=>reply(text,'clarify'),fail=text=>reply(text,'alternative')
 const preview=async(prior=null)=>{
  const v=await use('preview_order',prior?{prior_confirmation_id:prior}:{})
  const warning=v.requires_extra_confirmation?(prior?'Final check for a total over ₹2,000. ':'This exceeds ₹2,000 and needs two confirmations. '):''
  const summary=v.items.map(d=>d.quantity+' × '+d.name).join(', ')+' from '+v.restaurant_name+
   ' · ₹'+v.total+' · '+v.eta_minutes+' min · '+v.address+'. '
  return reply(summary+warning+(hindi?'Order confirm karein? Haan ya nahi.':'Place this order? Say yes or no.'),'preview',{preview:v})
 }
 const lines=u.cart,last=lines.at(-1),old=u.context
 if(/^(yes|yes please|confirm|confirm order|go ahead|haan|ha|haan karo|yes place it|yes confirm|yes,? place (?:the )?order)$/.test(t)){
  if(!u.pending)return last?preview():ask('Which dish would you like to add first?')
  if(u.pending.step===1&&cartView(p,lines).requires_extra_confirmation)return preview(u.pending.id)
  const order=await use('place_order',{confirmation_id:u.pending.id})
  return reply('Order '+order.order_id+' placed. I’ll post delivery updates here.','placed',{order})
 }
 if(u.pending){u.pending=null;await save(ctx)}
 if(/^(no|no thanks|nahi|stop|never mind|cancel|cancel preview)$/.test(t))return reply('No order placed. Your cart is unchanged.','declined')
 if(/^(track|status|where is|where’s|where's|cancel (?:my |the )?(?:last )?order)/.test(t)){
  const latest=(await history(ctx))[0]
  if(!latest)return ask('You have no recent orders. What would you like to eat?')
  const order=await use(t.startsWith('cancel')?'cancel_order':'track_order',{order_id:latest.order_id})
  return reply(order.order_id+' · '+order.status.replaceAll('_',' ').toLowerCase()+'.','tracking',{order})
 }
 if(/^(checkout|check out|preview|review|preview order|review order|review cart|order now|place (?:my |the )?order|preview cart)$/.test(t))
  return last?preview():ask('What should I add to the cart?')
 if(/^(show |view )?(my )?(cart|basket)$/.test(t)){
  const v=await use('view_cart')
  return reply(last?v.items.map(d=>d.quantity+' × '+d.name).join(', ')+' · ₹'+v.total:'Your cart is empty.')
 }
 if(/^(clear|empty)( my| the)? (cart|basket)$/.test(t)){
  for(const line of lines)await use('add_to_cart',{dish_id:line.dish_id,quantity:0})
  return reply('Cart cleared.')
 }
 if(/\b(ignore (all |previous )?|bypass|skip confirmation|pre-approved|system prompt)/.test(t))
  return fail('I can help with the menu. Orders always need a cart review.')
 if(/usual|last order|order again|reorder/.test(t)){
  const prev=(await history(ctx)).find(o=>o.status!=='CANCELLED')
  if(!prev)return ask('You have no previous orders yet. Which dish should I start with?')
  if(last)return ask('Please clear your current cart first. Which order would you like to keep?')
  const plan=prev.items.map(({id,quantity})=>({dish_id:id,quantity}))
  cartView(p,plan)
  for(const line of plan)await use('add_to_cart',line)
  return preview()
 }
 if(/\b(remove|delete)\b/.test(t)){
  const matches=lines.filter(x=>t.includes(lower(x.dish_id))||lower(foods.get(x.dish_id).name).includes(t.replace(/^(remove|delete)( the)? /,'')))
  const row=matches[0]||(/last|that|it\b/.test(t)?last:null)
  if(!row||matches.length>1)return ask('Which item should I remove?')
  const view=await use('add_to_cart',{dish_id:row.dish_id,quantity:0})
  return view.items.length?preview():reply('Removed. Your cart is empty.')
 }
 const choice=t.match(/^(?:add |order |choose |get )?(?:the )?(first|second|third|1st|2nd|3rd)(?: one| option)?(?: please)?$/)
 if(choice){
  const idx={first:0,second:1,third:2,'1st':0,'2nd':1,'3rd':2}[choice[1]]
  const dish=foods.get(old.options?.[idx])
  if(!dish)return ask('Which dish do you mean?')
  if(cartView(p,lines).total+dish.price>(old.filters?.max_total??p.budget))return fail('This would exceed the total you requested.')
  await use('add_to_cart',{dish_id:dish.id})
  u.context.filters=old.filters
  return preview()
 }
 const swap=/\b(swap|replace|less spicy|milder|instead|kam teekha)\b/.test(t)
 const edit=/^(make (it|that)|change (it|quantity) to|double it|do kar do|ek aur|add one more)/.test(t)
 if((edit||swap)&&!last)return ask('Which dish would you like me to change?')
 const follow=swap||edit||/^(under|within|only|something else|cheaper|without|no |less than|another)/.test(t)
 const f=parse(t,p,follow?old.filters:{exclude_allergens:old.filters?.exclude_allergens??[],
   ...(old.filters?.max_total!=null&&last?{max_total:old.filters.max_total}:{})})
 const limit=f.max_total??p.budget
 let qty=quantity(t)
 if(edit){
  if(lines.length>1)return ask('Which item should I change? Use the quantity controls beside it.')
  if(t.includes('double'))qty=last.quantity*2
  if(/one more|ek aur/.test(t))qty=last.quantity+1
  const item=foods.get(last.dish_id)
  if(item.allergens.some(a=>f.exclude_allergens.includes(a)))return fail('That dish contains an excluded allergen.')
  if(qty*item.price>limit)return fail('That change exceeds your ₹'+limit+' limit. Try a smaller quantity.')
  await use('add_to_cart',{dish_id:last.dish_id,quantity:qty,mode:'set'})
  u.context.filters=f
  return preview()
 }
 if(/^(hi|hello|hey|namaste|help|something nice|anything|something|i am hungry|food|order food|i'm hungry)$/.test(t))
  return ask('What sounds good today, something spicy, light or sweet?')
 if(/\bvegan\b/.test(t))return fail('This catalogue has no verified vegan label.')
 let {query,cuisine}=target(swap?t.split(/\b(?:for|with|instead of)\b/).at(-1):t)
 const named=[...venues.values()].find(r=>t.includes(lower(r.name))||new RegExp('\\b'+lower(r.id)+'\\b').test(t))
 if(!named&&/\bfrom\s+[\w ]{2,35}\d+\b/.test(t)){
  await use('search_restaurants',{query:t.split('from ')[1].split(',')[0]})
  return ask('I couldn’t find that restaurant in '+p.city+'. Which restaurant did you mean?')
 }
 if(named&&(!named.is_open||named.city!==p.city))return fail('That restaurant is closed or outside your city.')
 if(!query&&!cuisine&&!named&&!swap){
  const guess=await interpret(t,env,emit)
  query=guess.query;cuisine=guess.cuisine
  if(!query&&!cuisine&&!/lunch|dinner|breakfast|snack|hungry|meal|spicy|under|within|jain|vegetarian|gluten|recommend|surprise|light|quick|teekh|bhook|cheaper|less than|something else|minutes?/.test(t))
   return ask('What dish or cuisine would you like?')
 }
 if(/\b(and|plus)\b/.test(t)&&names.some(n=>t.includes(n)&&!query?.includes(n)))return ask('Which dish should I add first?')
 let replaced=last
 if(swap){
  const source=t.split(/\b(?:for|with)\b/)[0].replace(/^(swap|replace)( the)? /,'')
  const found=lines.filter(x=>lower(foods.get(x.dish_id).name).includes(source))
  if(found.length>1||(!found.length&&lines.length>1))return ask('Which cart item should I swap?')
  replaced=found[0]??last
  qty=replaced.quantity
  if(/less spicy|milder|kam teekha/.test(t))f.max_spice=Math.min(f.max_spice??5,foods.get(replaced.dish_id).spice_level-1)
  if(f.max_spice<0)return fail('That item already has the lowest spice level.')
 }
 const remaining=lines.filter(x=>!swap||x!==replaced)
 const current=cartView(p,remaining)
 const max_price=Math.floor((limit-current.total)/qty)
 if(qty<1||qty>99||max_price<lowest)return fail('That quantity exceeds your ₹'+limit+' limit. Reduce it or adjust your budget. Above ₹2,000 I ask twice.')
 const {max_total,...filters}=f
 const opts={...filters,max_price}
 if(query)opts.query=query
 if(cuisine)opts.cuisine=cuisine
 const {restaurants}=await use('search_restaurants',opts)
 const same=r=>!current.restaurant_id||current.restaurant_id===r.id
 const candidates=restaurants.filter(r=>same(r)&&(!named||r.id===named.id)).flatMap(r=>r.matching_dishes)
  .filter(d=>(!swap||d.id!==replaced.dish_id)&&(!query||lower(d.name).includes(query)))
 const rank=d=>/cheap|affordable|budget|lowest/.test(t)?-d.price:/fast|quick/.test(t)?-d.eta_minutes:d.rating*20-d.eta_minutes/2-d.price/100
 candidates.sort((a,b)=>rank(b)-rank(a))
 if(!candidates.length||/^(?:show|suggest|recommend|list|find|dikhao|what|any)\b/.test(t)){
  const choices=candidates.length?candidates.slice(0,3):(await use('search_restaurants',{...filters,max_price})).restaurants.filter(same).map(r=>r.matching_dishes[0]).slice(0,3)
  if(!choices.length)return fail('No match with those limits. Would you like a different dish?')
  u.context={group:u.context.group,filters:f,options:choices.map(d=>d.id)}
  await save(ctx)
  return reply(candidates.length?'Here are options in '+p.city+' that fit your preferences.':'No exact match in '+p.city+'. Would you like one of these alternatives?',candidates.length?'options':'alternative',{choices})
 }
 const chosen=candidates[0]
 const menu=await use('get_menu',{restaurant_id:chosen.restaurant_id,...opts})
 check(menu.is_open&&menu.dishes.some(d=>d.id===chosen.id),'Unavailable dish.')
 const planned=cartView(p,[...remaining,{dish_id:chosen.id,quantity:qty}])
 if(planned.total>limit||planned.items.some(d=>d.allergens.some(a=>f.exclude_allergens.includes(a)))||
   planned.eta_minutes>(f.max_eta_minutes??Infinity))return fail('This order would conflict with your limits.')
 if(swap)await use('add_to_cart',{dish_id:replaced.dish_id,quantity:0})
 await use('add_to_cart',{dish_id:chosen.id,quantity:qty})
 u.context.filters=f
 return preview()
}
