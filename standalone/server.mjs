import {DatabaseSync} from 'node:sqlite'
import {createServer} from 'node:http'
import {Readable} from 'node:stream'
import {readFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {handle} from '../core/http.mjs'
const root=new URL('../',import.meta.url)
const sql=new DatabaseSync(process.env.DB_PATH||fileURLToPath(new URL('twiggy.sqlite',root)))
sql.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
if(!sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get()){
 const schema=readdirSync(new URL('drizzle/',root)).find(n=>n.endsWith('.sql'))
 sql.exec('BEGIN;'+readFileSync(new URL('drizzle/'+schema,root),'utf8')+'COMMIT;')
}
// Match the prepared-statement surface used by D1.
const db={
 prepare(query){
  const stmt=sql.prepare(query)
  return {bind(...args){return {
   first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})
  }}}
 },
 batch(stmts){
  sql.exec('BEGIN IMMEDIATE')
  try{const out=stmts.map(s=>s.run());sql.exec('COMMIT');return out}
  catch(e){sql.exec('ROLLBACK');throw e}
 }
}
const mime={js:'text/javascript',css:'text/css',html:'text/html',png:'image/png',svg:'image/svg+xml'}
const server=createServer(async(req,res)=>{
 try{
  const proto=process.env.TRUST_PROXY==='1'&&req.headers['x-forwarded-proto']==='https'?'https':'http'
  const url=new URL(req.url,proto+'://'+req.headers.host)
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'")
  if(url.pathname==='/'||/^\/[\w.-]+\.(js|css|png|svg)$/.test(url.pathname)){
   const file=url.pathname==='/'?'index-local.html':url.pathname.slice(1)
   res.setHeader('Content-Type',mime[file.split('.').pop()])
   return res.end(readFileSync(new URL('public/'+file,root)))
  }
  const chunks=[]
  let size=0
  for await(const chunk of req){
   size+=chunk.length
   if(size>32768){res.writeHead(413).end();return}
   chunks.push(chunk)
  }
  const headers=new Headers(req.headers)
  headers.delete('oai-authenticated-user-id')
  headers.set('cf-connecting-ip',req.socket.remoteAddress||'local')
  const request=new Request(url,{method:req.method,headers,body:size?Buffer.concat(chunks):undefined})
  const response=await handle(request,db,process.env)
  res.writeHead(response.status,Object.fromEntries(response.headers))
  if(!response.body)return res.end()
  const stream=Readable.fromWeb(response.body)
  res.on('close',()=>stream.destroy())
  stream.on('error',()=>res.destroy()).pipe(res)
 }catch(e){if(!res.headersSent)res.writeHead(e.code==='ENOENT'?404:400);res.end()}
})
const port=Number(process.env.PORT||3000)
server.listen(port,process.env.HOST||'127.0.0.1',()=>console.log('Twiggy Genie running at http://localhost:'+port))
