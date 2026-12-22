import icons from './icons.js'
const basePath=location.pathname.replace(/\/$/,'')==='/twiggy'?'/twiggy':''
const $=s=>document.querySelector(s)
const ic=(name,size=19)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icons[name]||''}</svg>`
const esc=v=>String(v??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]))
const btn=(act,label,cls='',title='')=>`<button type="button" data-do="${esc(act)}" class="${cls}" ${title?'aria-label="'+esc(title)+'" title="'+esc(title)+'"':''}>${label}</button>`
const names={nonveg:'Non-veg',veg:'Vegetarian',jain:'Jain',eggetarian:'Eggetarian',tree_nut:'Tree nuts'}
const pretty=s=>names[s]||s[0].toUpperCase()+s.slice(1).toLowerCase().replaceAll('_',' ')
const money=n=>'₹'+Number(n).toLocaleString('en-IN')
const tiles=['Masala Dosa','Kadai Paneer','Veg Hakka Noodles','Biryani','Quinoa Salad','Pav Bhaji','Idli Sambar','Gulab Jamun','Veg Manchurian']
const tile=d=>tiles.findIndex(s=>d.name.includes(s)&&(s!=='Biryani'||d.veg_type==='veg'))
const terminal=o=>['CANCELLED','DELIVERED'].includes(o.status)
const tabs=[['chat','sparkles','Genie chat'],['explore','compass','Explore'],['orders','receipt-text','Orders']]
let token=localStorage.getItem('twiggy.session'),me,items=[],orders=[],messages=[],tab='chat',busy=false,voice=false
let query='',filter='All',shown=12,sort='Top rated',timer,epoch=0,shareTimer
const active=new Set()
const p=()=>me.profile,cart=()=>me.cart
const qty=()=>cart().items.reduce((a,d)=>a+d.quantity,0)
const food=id=>items.find(d=>d.id===id)||cart().items.find(d=>d.id===id)
let invite=location.hash.startsWith('#group=')?location.hash.slice(7):null
if(invite)history.replaceState({},'',location.pathname)
$('#app').innerHTML=`<header><div class="bar"></div></header><main><section id="left"></section><aside></aside></main>
<div id="mobile"></div><dialog></dialog><div hidden id="toast" role="status"></div>`
function toast(text){
 clearTimeout(timer);$('#toast').textContent=text;$('#toast').hidden=false
 timer=setTimeout(()=>$('#toast').hidden=true,3800)
}
async function request(path,body,method,stream){
 const r=await fetch(basePath+'/api/'+path,{method:method||(body?'POST':'GET'),
  headers:{'Content-Type':'application/json',...(token?{'X-Twiggy-Token':token}:{})},
  body:body?JSON.stringify(body):undefined})
 if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'Request failed. Please retry.')
 if(!stream)return r.json()
 const reader=r.body.pipeThrough(new TextDecoderStream()).getReader()
 let buffer=''
 while(true){
  const {value,done}=await reader.read()
  if(done)return
  buffer+=value
  const frames=buffer.split('\n\n');buffer=frames.pop()
  for(const rec of frames){
   const [name,payload]=rec.split('\n'),event=name.slice(7),data=JSON.parse(payload.slice(6))
   if(event==='failure')throw Error(data.message)
   stream(event,data)
  }
 }
}
function session(value){token=value;epoch++;localStorage.setItem('twiggy.session',token);messages=[];orders=[];tab='chat';query='';filter='All';active.clear();clearInterval(shareTimer)}
async function load(){
 if(!token)session((await request('eval/token',{city:'Bengaluru',diet:'veg',budget:500})).token)
 try{me=await request('me')}catch(e){
  if(!/expired|token/i.test(e.message))throw e
  session('');return load()
 }
 const data=await Promise.all([request('dishes'),request('orders')])
 items=data[0].dishes;orders=data[1].orders
 render();watchGroup()
 orders.filter(o=>!terminal(o)).forEach(o=>listen(o.order_id))
 if(invite)showGroup().catch(report)
}
function header(){
 $('.bar').innerHTML=`<button class="brand" data-do="chat"><img src="/favicon.svg" alt="">Twiggy<span>Genie</span></button>
 <nav>${tabs.map(([id,icon,name])=>btn(id,ic(icon)+name,id===tab?'selected':'')).join('')}</nav>
 <div class="account">${btn('profile',ic('map-pin',18)+esc(p().city)+ic('chevron-down',15),'city')+
 btn('account',me.email?esc(me.email[0].toUpperCase()):ic('user-round',21),'avatar','Account and sign in')}</div>`
}
function stepper(d){
 return `<div class="step">${btn('minus:'+d.id,ic('minus',14),'','Remove one '+d.name)}${d.quantity}${btn('add:'+d.id,ic('plus',14),'','Add one '+d.name)}</div>`
}
function card(d,full=false){
 const ix=tile(d),placed=cart().items.find(x=>x.id===d.id)
 return `<article class="dish"><button class="info" data-do="dish:${d.id}">${ix>=0?`<div class="photo t${ix}"></div>`:`<div class="photo alt">${ic('cooking-pot',36)}</div>`}
 <div class="details"><b><i class="mark ${d.veg_type==='veg'?'':'red'}"></i>${esc(full?d.name:d.name.split(' (')[0])}</b><small>${esc(d.restaurant_name)}</small>
 <div class="meta"><span>${ic('star',14)}${d.rating.toFixed(1)}</span><em></em>${ic('clock-3',14)} ${d.eta_minutes} min</div></div></button>
 <div class="price"><b>${money(d.price)}</b>${placed?stepper(placed):btn('add:'+d.id,'Add '+ic('plus',15),'add','Add '+d.name)}</div></article>`
}
function renderCart(){
 const c=cart(),prefs=[pretty(p().diet),...p().allergens.map(a=>'No '+pretty(a).toLowerCase()),'Up to '+money(p().budget)]
 $('aside').innerHTML=`<div class="panel cart"><div class="line heading"><h2>${ic('shopping-bag',23)}Your cart <small>${qty()}</small></h2>
 ${qty()?btn('clear','Clear','link'):''}${btn('close-cart',ic('x'),'closecart','Close cart')}</div>
 ${!qty()?`<div class="empty"><img src="/bag.svg" alt=""><h3>Your cart is empty</h3><p>Ask Genie for ideas or add a dish<br>to get started.</p></div>`:
 `<h3 class="store">${esc(c.restaurant_name)}</h3>${c.items.map(d=>`<div class="cartrow"><div>${esc(d.name)}<small>${money(d.subtotal)}</small></div>${stepper(d)}</div>`).join('')}
 <div class="line total">Total <b>${money(c.total)}</b></div><p>${c.eta_minutes} min to ${esc(p().address)}</p>
 ${btn('review','Review order','primary wide')+btn(me.sharing?'stopgroup':'invite',me.sharing?'End group link':'Invite friends to add dishes','link wide')}`}</div>
 <div class="panel prefs"><div class="line"><h3>${ic('sliders-horizontal',18)}Your preferences</h3>${btn('profile','Edit','link')}</div>
 <div class="tags">${prefs.map((s,i)=>`<span>${ic(i===0?'leaf':i===prefs.length-1?'indian-rupee':'shield-check',15)}${esc(s)}</span>`).join('')}</div></div>`
 $('#mobile').innerHTML=btn('show-cart',ic('shopping-bag')+'Cart · '+qty()+(qty()?' · '+money(c.total):''),'primary')
}
function picks(){
 const hour=Number(new Date().toLocaleString('en-US',{hour:'numeric',hourCycle:'h23',timeZone:'Asia/Kolkata'}))
 const order=hour<11?[0,6,5,4,1,2,3,8,7]:hour<16?[1,3,2,0,4,5,6,7,8]:hour<19?[0,1,2,5,8,3,4,7,6]:[1,2,0,3,4,5,8,6,7]
 const list=[],rank=d=>d.rating*14-d.eta_minutes*.46-d.price*.02
 const sorted=items.slice().sort((a,b)=>rank(b)-rank(a))
 for(const t of order){const d=sorted.find(x=>tile(x)===t);if(d)list.push(d)}
 for(const d of sorted)if(!list.some(x=>x.name.split(' (')[0]===d.name.split(' (')[0]))list.push(d)
 return list.slice(0,3)
}
function landing(){
 const prompts=[['flame','Something spicy','Order something spicy under ₹300'],['timer','Under 30 min','Suggest something that arrives in 30 minutes'],['indian-rupee','Under ₹200','Show me food under ₹200'],['salad','Light & healthy','Suggest a light lunch']]
 if(orders.some(o=>o.status!=='CANCELLED'))prompts[3]=['rotate-ccw','My usual','Repeat my last order']
 return `<div class="hero"><div class="hello">${ic('sparkles',18)}Hi, I’m Genie</div>
 <h1>What are you <span>craving?</span></h1><p>Tell me your mood, budget or delivery time.</p><img src="/chef.svg" alt=""></div>
 <div class="chips">${prompts.map(([i,t,q])=>btn('ask:'+q,ic(i,18)+t)).join('')}</div>
 <div class="line sub"><h2>Genie’s picks for you</h2>${btn('explore','View all','link')}</div>
 <div class="cards">${picks().map(d=>card(d)).join('')||'<p>No options fit your filters. Edit your preferences to see more.</p>'}</div>`
}
function bubble(m,i){
 const trace=m.calls?.length?`<details><summary>${ic('zap',14)}${m.calls.length} tool call${m.calls.length===1?'':'s'}</summary>${m.calls.map(t=>`<code>${esc(t.name)} ${esc(t.detail)}</code>`).join('')}</details>`:''
 const confirm=m.kind==='preview'&&i===messages.length-1
 return `<div class="message ${m.user?'mine':''}">${m.user?'':'<img src="/favicon.svg" alt="Genie">'}<div>${trace}<p>${esc(m.text)||'Thinking…'}</p>
 ${m.choices?'<div class="cards">'+m.choices.map(d=>card(d,true)).join('')+'</div>':''}
 ${confirm?'<div class="actions">'+btn('ask:yes',m.preview.confirmation_step===1&&m.preview.requires_extra_confirmation?'Yes, review again':'Yes, place order','primary')+btn('ask:no','No, keep cart','outline')+'</div>':''}
 ${m.order?orderBlock(orders.find(o=>o.order_id===m.order.order_id)||m.order):''}</div></div>`
}
function conversation(){
 return `<div class="line sub"><h2>${ic('sparkles')}Genie chat</h2>${btn('new',ic('message-circle-plus')+'New chat','link')}</div><div id="log" aria-live="polite">${messages.map(bubble).join('')}</div>`
}
function compose(){
 return `<div class="dock"><form id="chatForm"><input id="message" placeholder="Ask Genie to find or order food…" aria-label="Message Genie" maxlength="800" autocomplete="off" required>
 ${btn('sound',ic(voice?'volume-2':'volume-x',20),'sound','Toggle spoken replies')+btn('mic',ic('mic',21),'','Speak your order')}
 <button type="submit" class="send" aria-label="Send message" ${busy?'disabled':''}>${ic('send-horizontal',21)}</button></form>
 <small>${ic('shield-check',14)} Genie always asks before placing an order.</small></div>`
}
function orderBlock(o){
 const stages=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED']
 return `<section class="receipt" data-order="${o.order_id}"><div class="line"><b>${esc(o.restaurant_name)}</b><b>${money(o.total)}</b></div>
 <small>${o.order_id} · ${new Date(o.placed).toLocaleString('en-IN')}</small><p>${o.items.map(x=>x.quantity+' × '+esc(x.name)).join(', ')}</p>
 <div class="line"><strong>${ic('bike',19)}${pretty(o.status)}</strong>${stages.slice(0,3).includes(o.status)?btn('cancel:'+o.order_id,'Cancel order','link'):''}</div>
 ${o.status==='CANCELLED'?'':'<div class="progress">'+stages.map((s,i)=>'<i class="'+(i<=stages.indexOf(o.status)?'on':'')+'"></i>').join('')+'</div>'}
 <small>Simulated delivery · ${esc(o.address)}</small></section>`
}
function explore(){
 return `<div class="line sub"><h2>Explore ${esc(p().city)}</h2>${btn('profile',ic('sliders-horizontal')+'Preferences','link')}</div>
 <div class="filters"><label>${ic('search')}<input id="search" placeholder="Dish, restaurant or cuisine" value="${esc(query)}"></label>
 <select id="cuisine" aria-label="Cuisine">${['All',...new Set(items.map(d=>d.cuisine))].map(c=>`<option value="${c}" ${c===filter?'selected':''}>${c==='All'?'All cuisines':c}</option>`).join('')}</select>
 <select id="sort" aria-label="Sort">${['Top rated','Fastest','Lowest price'].map(s=>`<option ${sort===s?'selected':''}>${s}</option>`).join('')}</select></div><div id="results"></div>`
}
function results(){
 const list=items.filter(d=>(filter==='All'||filter===d.cuisine)&&[d.name,d.restaurant_name,d.cuisine,d.id].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
 list.sort((a,b)=>sort==='Top rated'?b.rating-a.rating:sort==='Fastest'?a.eta_minutes-b.eta_minutes:a.price-b.price)
 $('#results').innerHTML=`<p>${list.length} dishes matching your preferences</p><div class="cards">${list.slice(0,shown).map(d=>card(d,true)).join('')}</div>${list.length>shown?btn('more','Show more','outline more'):''}`
}
function render(){
 const draft=$('#message')?.value||''
 header();renderCart()
 $('#left').innerHTML=tab==='chat'?(messages.length?conversation():landing())+compose():tab==='explore'?explore():
  `<div class="line sub"><h2>Your orders</h2>${btn('orders',ic('refresh-cw',15)+'Refresh','link')}</div>${orders.map(orderBlock).join('')||'<p>No orders yet. Your confirmed orders will appear here.</p>'}`
 if(tab==='explore')results()
 if($('#message'))$('#message').value=draft
}
function dialog(title,content){
 $('dialog').innerHTML=`<div class="line"><h2>${esc(title)}</h2>${btn('close',ic('x'),'','Close')}</div>${content}`
 if(!$('dialog').open)$('dialog').showModal()
}
function profileForm(){
 const fields=(list,selected)=>list.map(x=>`<option value="${x}" ${x===selected?'selected':''}>${pretty(x)}</option>`).join('')
 dialog('Delivery & preferences',`<form id="profileForm" class="stack">
 <div class="pair"><label>City<select name="city">${fields(Object.keys(me.cities),p().city)}</select></label>
 <label>Diet<select name="diet">${fields(me.diets,p().diet)}</select></label></div>
 <label>Delivery address<input name="address" required maxlength="160" value="${esc(p().address)}"></label>
 <details><summary>Delivery coordinates for ETA</summary><p>Defaults to the city centre. Enter delivery coordinates for a closer estimate.</p>
 <div class="pair">${['lat','lng'].map(key=>`<label>${key==='lat'?'Latitude':'Longitude'}<input type="number" name="${key}" step="any" required value="${p()[key]}"></label>`).join('')}</div></details>
 <label>Order budget (₹)<input name="budget" type="number" min="0" max="100000" required value="${p().budget}"></label>
 <b>Exclude allergens</b><div class="checks">${me.allergens.map(a=>`<label><input type="checkbox" name="allergens" value="${a}" ${p().allergens.includes(a)?'checked':''}>${pretty(a)}</label>`).join('')}</div>
 ${qty()?'<label class="check"><input name="clear" type="checkbox">Clear current cart when saving</label>':''}
 <button class="primary">Save preferences</button></form>`)
}
function account(signup=false){
 if(me.email)return dialog('Your account',`<p>Signed in as ${esc(me.email)}</p><div class="stack">${btn('profile','Delivery & preferences','outline')+btn('logout','Sign out','primary')}</div>`)
 dialog(signup?'Create account':'Sign in',`<p>You’re exploring as a guest. Your account has its own orders and cart.</p>
 <form id="authForm" class="stack" data-kind="${signup?'signup':'login'}">
 <label>Email<input name="email" type="email" required autocomplete="email"></label>
 <label>Password<input name="password" type="password" required minlength="8" autocomplete="${signup?'new':'current'}-password" placeholder="8 or more characters"></label>
 <button class="primary">${signup?'Create account':'Sign in'}</button>${btn(signup?'account':'signup',signup?'Already registered? Sign in':'Create a new account','link')}</form>`)
}
async function listen(id){
 if(active.has(id))return
 const stamp=epoch;active.add(id)
 try{await request('orders/'+id+'/events',null,'GET',(type,o)=>{
  if(type!=='order'||stamp!==epoch)return
  const prev=orders.find(x=>x.order_id===id)
  if(prev&&prev.status!==o.status)toast(o.restaurant_name+' · '+pretty(o.status))
  orders=[o,...orders.filter(x=>x.order_id!==id)].sort((a,b)=>b.placed-a.placed)
  document.querySelectorAll('[data-order="'+id+'"]').forEach(el=>el.outerHTML=orderBlock(o))
 })}catch{if(stamp===epoch)toast('Tracking paused. Open Orders to refresh.')}
 finally{if(stamp===epoch)active.delete(id)}
}
function bottom(){requestAnimationFrame(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}))}
async function send(text){
 if(busy||!text.trim())return
 busy=true;tab='chat';$('aside').classList.remove('show')
 if($('#message'))$('#message').value=''
 const shown_preview=messages.at(-1)?.preview?.confirmation_id??null
 const msg={text:'',calls:[]}
 messages.push({user:true,text},msg)
 render();bottom()
 try{
  await request('chat',{message:text,shown_preview},'POST',(type,data)=>{
   if(type==='tool')msg.calls.push(data)
   if(type==='delta')msg.text+=data
   if(type==='done')Object.assign(msg,data)
   const el=$('#log')?.lastElementChild
   if(el){el.outerHTML=bubble(msg,messages.length-1);bottom()}
  })
  if(msg.kind==='placed'){me.sharing=false;watchGroup()}
  if(msg.order){orders=[msg.order,...orders.filter(x=>x.order_id!==msg.order.order_id)];if(!terminal(msg.order))listen(msg.order.order_id)}
  if(voice&&'speechSynthesis'in window){const u=new SpeechSynthesisUtterance(msg.text);u.lang='en-IN';speechSynthesis.speak(u)}
 }catch(e){msg.text=e.message}
 finally{busy=false;me.cart=await request('cart');render();bottom()}
}
function watchGroup(){
 clearInterval(shareTimer)
 if(!me.sharing)return
 shareTimer=setInterval(async()=>{
  if(busy||document.hidden)return
  try{
   const updated=await request('me')
   if(!updated.sharing)clearInterval(shareTimer)
   if(JSON.stringify(cart())!==JSON.stringify(updated.cart)||!updated.sharing){
    me=updated
    if(messages.at(-1)?.kind==='preview')messages.push({text:'The group cart changed. Please review it again.'})
    render();toast('Group cart updated')
   }
  }catch{clearInterval(shareTimer)}
 },5000)
}
async function showGroup(){
 const g=await request('group/menu',{invite})
 dialog('Add to a group order','<p>'+esc(g.restaurant)+' · Only the host can check out.</p>'+g.dishes.map(d=>'<div class="cartrow"><div>'+esc(d.name)+' · '+money(d.price)+'<small>'+pretty(d.veg_type)+' · '+(d.allergens.map(pretty).join(', ')||'No allergens listed')+'</small></div>'+btn('contribute:'+d.id,'Add','add')+'</div>').join(''))
}
async function action(code){
 const [act,...parts]=code.split(':'),arg=parts.join(':')
 if(act==='close')return $('dialog').close()
 if(act==='show-cart')return $('aside').classList.add('show')
 if(act==='close-cart')return $('aside').classList.remove('show')
 if(busy)return toast('Please wait for Genie to finish.')
 if(tabs.some(x=>x[0]===act)){
  tab=act
  if(tab==='orders'){orders=(await request('orders')).orders;orders.filter(o=>!terminal(o)).forEach(o=>listen(o.order_id))}
  render();scrollTo(0,0);return
 }
 if(act==='more'){shown+=12;return results()}
 if(act==='new'){await request('chat',{message:'no'},'POST',()=>{});messages=[];render();return}
 if(act==='ask'||act==='review')return send(act==='review'?'Review order':arg)
 if(act==='sound'){
  if(!('speechSynthesis'in window))return toast('Spoken replies unavailable in this browser.')
  voice=!voice;if(!voice)speechSynthesis.cancel();render();return toast(voice?'Spoken replies on':'Spoken replies off')
 }
 if(act==='mic'){
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
  if(!Recognition)return toast('Voice input needs a browser with speech recognition.')
  const rec=new Recognition();rec.lang='en-IN'
  rec.onresult=e=>{if($('#message')){$('#message').value=e.results[0][0].transcript;$('#message').focus()}}
  rec.onerror=()=>toast('Voice input stopped. Check microphone permission or type instead.')
  rec.start();return toast('Listening… Review the text before sending.')
 }
 if(act==='invite'){
  const result=await request('group/create',{})
  me.sharing=true;watchGroup()
  if(messages.at(-1)?.kind==='preview')messages.push({text:'Your group link is active. Review the cart again before ordering.'})
  render()
  return dialog('Invite friends','<p>Anyone with this link can add eligible dishes for 30 minutes. Only you can order. Review the final total before confirming.</p><div class="stack"><input aria-label="Invitation link" id="invite" readonly value="'+esc(location.origin+basePath+'#group='+result.invite)+'">'+btn('copy','Copy link','primary')+'</div>')
 }
 if(act==='copy'){$('#invite').select();await navigator.clipboard.writeText($('#invite').value);$('dialog').close();return toast('Group link copied')}
 if(act==='stopgroup'){await request('group/stop',{});me.sharing=false;watchGroup();render();return toast('Group link ended')}
 if(act==='contribute'){
  await request('group/add',{invite,dish_id:arg})
  return dialog('Added to group order','<p>The host will see your dish in their cart.</p>'+btn('groupmenu','Add another','outline'))
 }
 if(act==='groupmenu')return showGroup()
 if(act==='profile')return profileForm()
 if(act==='account'||act==='signup')return account(act==='signup')
 if(act==='logout'){await request('logout',{});session('');$('dialog').close();return load()}
 if(act==='dish'){
  const d=food(arg)
  return dialog(d.name,`<p>${esc(d.restaurant_name)} · ${d.cuisine} · ${d.id}</p><p>${pretty(d.veg_type)} ${d.jain_friendly?'· Jain-friendly':''} · Spice ${d.spice_level}/5</p>
   <p>Listed allergens · ${d.allergens.map(pretty).join(', ')||'None listed'}</p><p>${d.prep_minutes} min prep + ${d.travel_minutes} min travel (${d.distance_km} km)</p>
   ${btn('add:'+arg,'Add to cart · '+money(d.price),'primary wide')}`)
 }
 if(act==='cancel')return dialog('Cancel this order?',`<p>${esc(arg)} will stop before dispatch.</p>${btn('cancel-ok:'+arg,'Confirm cancellation','primary wide')}`)
 if(act==='cancel-ok'){
  const o=await request('orders/'+arg+'/cancel',{})
  orders=orders.map(old=>old.order_id===arg?o:old)
  $('dialog').close();render();return toast('Order cancelled.')
 }
 if(['add','minus','clear'].includes(act)){
  const old=cart().items.find(d=>d.id===arg)?.quantity||0
  if(act==='add'&&qty()&&cart().restaurant_id!==food(arg).restaurant_id)
   return dialog('Different restaurant',`<p>You have items from ${esc(cart().restaurant_name)}. Finish that order or clear your cart before switching.</p>${btn('close','Keep my cart','primary wide')}`)
  me.cart=act==='clear'?await request('cart',null,'DELETE'):await request('cart',{dish_id:arg,mode:'set',quantity:old+(act==='add'?1:-1)})
  $('dialog').close()
  if(messages.at(-1)?.kind==='preview')messages.push({text:'Cart changed. Review the new total before confirming.'})
  if(!qty()){me.sharing=false;watchGroup()}
  render();toast(act==='clear'?'Cart cleared':act==='add'?'Added to your cart':'Cart updated')
 }
}
function report(e){
 if($('dialog').open){
  $('dialog .error')?.remove()
  $('dialog').insertAdjacentHTML('beforeend','<p class="error">'+esc(e.message)+'</p>')
 }else toast(e.message)
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-do]');if(el)action(el.dataset.do).catch(report)})
document.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value;shown=12;results()}})
document.addEventListener('change',e=>{
 if(e.target.id==='sort'){sort=e.target.value;results()}
 if(e.target.id==='cuisine'){filter=e.target.value;shown=12;results()}
 if(e.target.name==='city'){
  const {elements:a}=e.target.form,city=e.target.value
  a.address.value=city+' city centre';a.lat.value=me.cities[city][0];a.lng.value=me.cities[city][1]
 }
})
document.addEventListener('submit',async e=>{
 e.preventDefault();const form=e.target,f=new FormData(form)
 try{
  if(form.id==='chatForm')return await send($('#message').value)
  if(form.id==='profileForm'){
   await request('profile',{...Object.fromEntries(f),budget:+f.get('budget'),lat:+f.get('lat'),lng:+f.get('lng'),allergens:f.getAll('allergens'),clear_cart:f.has('clear')},'PATCH')
   messages=[];filter='All';query=''
  }else if(form.id==='authForm')session((await request(form.dataset.kind,{...Object.fromEntries(f),profile:p()})).token)
  $('dialog').close();await load()
 }catch(e){report(e)}
})
load().catch(e=>{$('#left').innerHTML='<h2>Unable to load your menu</h2><p>'+esc(e.message)+'</p>';report(e)})
