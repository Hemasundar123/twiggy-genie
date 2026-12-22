import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
export const url=process.env.BASE_URL||'http://127.0.0.1:39179'
export async function suite(run){
 let child
 try{
  if(!process.env.BASE_URL){
   child=spawn(process.execPath,[fileURLToPath(new URL('../standalone/server.mjs',import.meta.url))],
    {env:{...process.env,DB_PATH:':memory:',PORT:'39179',HOST:'127.0.0.1',LLM_API_KEY:''},stdio:['ignore','pipe','inherit']})
   await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Server failed to start')})])
  }
  await run()
 }finally{if(child)child.kill()}
}
export async function request(path,token,body,method){
 const r=await fetch(url+path,{method:method||(body?'POST':'GET'),
  headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',...(token?{Authorization:'Bearer '+token}:{})},
  body:body?JSON.stringify(body):undefined})
 if(!r.ok)throw Error(r.status+' '+await r.text())
 if(r.headers.get('content-type').includes('text/event-stream')){
  const events=(await r.text()).trim().split(/\r?\n\r?\n/).map(frame=>{
   const [type,line]=frame.split(/\r?\n/);return [type.slice(7),JSON.parse(line.slice(6))]
  })
  const done=events.find(x=>x[0]==='done')?.[1]
  if(!done)throw Error(JSON.stringify(events.at(-1)))
  return {...done,calls:events.filter(e=>e[0]==='tool').map(e=>e[1].name),usage:events.find(e=>e[0]==='usage')?.[1]}
 }
 return r.json()
}
export const fresh=async profile=>(await request('/api/eval/token',null,profile)).token
export const chat=(token,message)=>request('/api/chat',token,{message})
export async function mcp(token,name,args={}){
 const data=await request('/mcp',token,{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})
 if(data.error||data.result.isError)throw Error(data.error?.message||data.result.content[0].text)
 return data.result.structuredContent
}
