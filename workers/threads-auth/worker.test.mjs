import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./worker.mjs',import.meta.url),'utf8').replace('import queue from "./queue.json";', 'const queue=[];').replace('"./replies.mjs"',JSON.stringify(new URL('./replies.mjs',import.meta.url).href));
const {ThreadsQueue,default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
function storage(){const map=new Map();return {get:async k=>map.get(k),put:async(k,v)=>map.set(k,structuredClone(v)),delete:async k=>map.delete(k),list:async()=>map,transaction:async fn=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)})};}
const post={id:'future-slot',text:'Example',imageUrl:'https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/main/media/example.jpg',imageReviewed:true,altText:'Illustration'};
const req=p=>new Request('https://internal/publish',{method:'POST',body:JSON.stringify({post:p})});
test('image container is published once; duplicate slot returns receipt',async()=>{
 const calls=[];globalThis.fetch=async url=>{calls.push(String(url));return Response.json(url.includes('/me/threads?fields=')?{data:[]}:url.includes('threads_publish')?{id:'post-id'}:url.includes('fields=status')?{status:'FINISHED'}:url.includes('fields=permalink')?{permalink:'https://threads.net/example'}:{id:'container-id'});};
 const q=new ThreadsQueue({storage:storage()},{THREADS_ACCESS_TOKEN:'mock'});
 assert.equal((await (await q.fetch(req(post))).json()).id,'post-id');
 await q.fetch(req(post));
 assert.equal(calls.filter(x=>x.includes('media_type=IMAGE')).length,1);
 assert.equal(calls.filter(x=>x.includes('threads_publish')).length,1);
 assert.ok(calls.some(x=>x.includes('alt_text=Illustration')));
});
test('ambiguous publish failure is claimed, reconciled by text before any retry',async()=>{
 let visible=false,creates=0;
 globalThis.fetch=async url=>{
 if(url.includes('/me/threads?fields='))return Response.json({data:visible?[{id:'real-post',text:post.text}]:[]});
 if(url.includes('threads_publish'))throw new Error('connection lost');
 if(url.includes('fields=status'))return Response.json({status:'FINISHED'});
 creates++;return Response.json({id:'container'});
 };
 const q=new ThreadsQueue({storage:storage()},{THREADS_ACCESS_TOKEN:'mock'});
 await assert.rejects(q.fetch(req(post)),/connection lost/);
 assert.equal((await q.fetch(req(post))).status,409);
 visible=true;
 assert.equal((await (await q.fetch(req(post))).json()).id,'real-post');
 assert.equal(creates,1);
});
test('unreviewed media is rejected; legacy text still auto publishes',async()=>{
 let calls=[];globalThis.fetch=async url=>{calls.push(url);return Response.json(url.includes('fields=')?{data:[]}:{id:'text-post'});};
 const q=new ThreadsQueue({storage:storage()},{THREADS_ACCESS_TOKEN:'mock'});
 assert.equal((await q.fetch(req({...post,imageReviewed:false}))).status,400);
 assert.equal(calls.length,0);
 await q.fetch(req({id:'text',text:'Plain text'}));
 assert.ok(calls.some(x=>x.includes('auto_publish_text=true')));
});
test('Telegram webhook rejects missing or wrong secrets before forwarding',async()=>{
 let forwarded=0;
 const env={THREADS_REVIEW_WEBHOOK_SECRET:'secret-value',THREADS_REPLIES:{getByName:()=>({fetch:async()=>{forwarded++;return Response.json({ok:true});}})}};
 for(const secret of ['', 'wrong-secret','secret-valuX']){
  const response=await worker.fetch(new Request('https://worker/telegram-review',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret},body:'{}'}),env);
  assert.equal(response.status,403);
 }
 assert.equal(forwarded,0);
 assert.equal((await worker.fetch(new Request('https://worker/telegram-review',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'secret-value'},body:'{}'}),env)).status,200);
 assert.equal(forwarded,1);
});
test('comments are checked exactly three times per day without changing publication cron',async()=>{
 const ticks=[],pending=[];
 const env={THREADS_QUEUE:{getByName:()=>({})},THREADS_REPLIES:{getByName:()=>({fetch:async()=>{ticks.push(true);return Response.json({ok:true});}})}};
 for(let quarter=0;quarter<96;quarter++){
  await worker.scheduled({scheduledTime:Date.UTC(2026,10,21,0,quarter*15)},env,{waitUntil:p=>pending.push(p)});
 }
 await Promise.all(pending);assert.equal(ticks.length,3);
});
test('reviewed GIF uses native attachment and publishes one container, not bare text',async()=>{
 const calls=[];globalThis.fetch=async url=>{calls.push(String(url));return Response.json(url.includes('/me/threads?fields=')?{data:[]}:url.includes('threads_publish')?{id:'gif-post'}:url.includes('fields=status')?{status:'FINISHED'}:url.includes('fields=permalink')?{permalink:'https://threads.net/gif'}:{id:'gif-container'});};
 const q=new ThreadsQueue({storage:storage()},{THREADS_ACCESS_TOKEN:'mock'});
 const p={id:'gif',publishAt:'2026-11-26T19:00:00+07:00',text:'Book',gifAttachment:{provider:'GIPHY',gif_id:'DPH2d2WQsvTVEDVa2p'},gifReviewed:true,altText:'Book animation'};
 const receipt=await (await q.fetch(req(p))).json();await q.fetch(req(p));
 assert.equal(receipt.attachment,'GIF');
 const create=calls.find(x=>x.includes('gif_attachment='));assert.ok(create);
 assert.equal(new URL(create).searchParams.get('auto_publish_text'),null);
 assert.deepEqual(JSON.parse(new URL(create).searchParams.get('gif_attachment')),p.gifAttachment);
 assert.equal(calls.filter(x=>x.includes('threads_publish')).length,1);
});
test('future bare posts, mixed media and unreviewed GIF never reach Meta',async()=>{
 let count=0;globalThis.fetch=async()=>{count++;throw Error('unexpected request');};
 const q=new ThreadsQueue({storage:storage()},{THREADS_ACCESS_TOKEN:'mock'});
 for(const p of [
  {id:'bare',text:'Bare',publishAt:'2026-11-27T12:30:00+07:00'},
  {id:'unreviewed',gifAttachment:{provider:'GIPHY',gif_id:'abc'}},
  {...post,gifAttachment:{provider:'GIPHY',gif_id:'abc'},gifReviewed:true},
  {id:'bad',gifAttachment:{provider:'OTHER',gif_id:'abc'},gifReviewed:true,altText:'GIF'}
 ]) assert.equal((await q.fetch(req(p))).status,400);
 assert.equal(count,0);
});
test('GIF timeout cannot retry publication or downgrade to text',async()=>{
 let creates=0;globalThis.fetch=async url=>{
  if(url.includes('/me/threads?fields='))return Response.json({data:[]});
  if(url.includes('fields=status'))return Response.json({status:'FINISHED'});
  if(url.includes('threads_publish'))throw Error('ambiguous');
  creates++;return Response.json({id:'container'});
 };
 const q=new ThreadsQueue({storage:storage()},{THREADS_ACCESS_TOKEN:'mock'});
 const p={id:'uncertain-gif',text:'Book',gifAttachment:{provider:'GIPHY',gif_id:'abc'},gifReviewed:true,altText:'Book'};
 await assert.rejects(q.fetch(req(p)),/ambiguous/);assert.equal((await q.fetch(req(p))).status,409);assert.equal(creates,1);
});
test('all queued posts after visual cutover have reviewed media; historical slots unchanged',()=>{
 const queue=JSON.parse(readFileSync(new URL('./queue.json',import.meta.url),'utf8'));
 for(const p of queue.filter(x=>Date.parse(x.publishAt)>=Date.parse('2026-11-26T00:00:00+07:00'))){
  assert.ok(p.imageUrl&&p.imageReviewed&&p.altText || p.gifAttachment&&p.gifReviewed&&p.altText,p.id);
 }
});

test('paused queue skips due posts while preserving three daily reply checks',async()=>{
 const due={id:'paused-due',text:'Do not publish',publishAt:'2026-12-05T12:30:00+07:00'};
 const withDue=source.replace('const queue=[];', 'const queue='+JSON.stringify([due])+';').replace('const POST_QUEUE_PAUSED = false;', 'const POST_QUEUE_PAUSED = true;');
 const {default:paused}=await import('data:text/javascript;base64,'+Buffer.from(withDue).toString('base64'));
 let ticks=0;const pending=[];
 const env={THREADS_QUEUE:{getByName:()=>{throw Error('paused queue touched');}},THREADS_REPLIES:{getByName:()=>({fetch:async()=>{ticks++;return Response.json({ok:true});}})}};
 for(let quarter=0;quarter<96;quarter++) await paused.scheduled({scheduledTime:Date.UTC(2026,11,5,0,quarter*15)},env,{waitUntil:p=>pending.push(p)});
 await Promise.all(pending);assert.equal(ticks,3);
 const status=await (await paused.fetch(new Request('https://worker/media-status'),env)).json();
 assert.equal(status.queuePaused,true);assert.deepEqual(status.upcoming,[]);
});

test('resumed personal-blog queue sends only due slot with its media',async()=>{
 const due={id:'blog-due',publishAt:'2026-12-05T22:00:00+07:00',text:'Example',gifAttachment:{provider:'GIPHY',gif_id:'abc'},gifReviewed:true,altText:'Reaction'};
 const later={...due,id:'blog-later',publishAt:'2026-12-06T12:30:00+07:00'};
 const withDue=source.replace('const queue=[];', 'const queue='+JSON.stringify([due,later])+';');
 const {default:active}=await import('data:text/javascript;base64,'+Buffer.from(withDue).toString('base64'));
 const sent=[];const env={THREADS_QUEUE:{getByName:()=>({fetch:async(url,options)=>{sent.push(JSON.parse(options.body).post);return Response.json({id:'published'});}})}};
 await active.scheduled({scheduledTime:Date.parse('2026-12-05T22:01:00+07:00')},env,{waitUntil:()=>{throw Error('unexpected reply scan');}});
 assert.deepEqual(sent,[due]);
 const status=await(await active.fetch(new Request('https://worker/media-status'),env)).json();assert.equal(status.queuePaused,false);
});

const comic={...post,publishAt:'2026-12-08T19:00:00+07:00',imageUrl:'https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/examplecommit/media/threads/khan/story.png',visualStyle:'khan-comic-v1',mascot:'khan',storyReviewed:true,storyBeat:'Hero acts, obstacle appears, comic reaction.'};
test('Khan cutover rejects legacy images and incomplete comic reviews before Meta calls',async()=>{
 let calls=0;globalThis.fetch=async()=>{calls++;throw Error('Meta must not be called');};
 const q=new ThreadsQueue({storage:storage()},{});
 for(const patch of [{visualStyle:undefined},{mascot:undefined},{storyReviewed:false},{storyBeat:''},{storyBeat:42},{imageUrl:post.imageUrl},{imageUrl:comic.imageUrl+'?fake=1'}]){
  const response=await q.fetch(req({...comic,...patch}));assert.equal(response.status,400,JSON.stringify(patch));
 }
 assert.equal(calls,0);
});
test('reviewed Khan story passes cutover and keeps media confirmation',async()=>{
 let images=0;globalThis.fetch=async url=>{
  if(url.includes('/me/threads?fields='))return Response.json({data:[]});
  if(url.includes('fields=status'))return Response.json({status:'FINISHED'});
  if(url.includes('threads_publish'))return Response.json({id:'comic-post'});
  if(url.includes('fields=permalink'))return Response.json({permalink:'https://threads.net/comic',media_type:'IMAGE',media_url:'https://cdn.example/comic.png'});
  images++;return Response.json({id:'comic-container'});
 };
 const q=new ThreadsQueue({storage:storage()},{});
 const receipt=await(await q.fetch(req(comic))).json();assert.equal(receipt.id,'comic-post');assert.equal(receipt.mediaVerified,true);assert.equal(images,1);
});
test('reviewed GIF remains publishable after Khan cutover',async()=>{
 globalThis.fetch=async url=>Response.json(url.includes('/me/threads?fields=')?{data:[]}:url.includes('fields=status')?{status:'FINISHED'}:url.includes('fields=permalink')?{permalink:'https://threads.net/reaction',gif_url:'https://cdn.example/reaction.gif'}:{id:'gif-post'});
 const q=new ThreadsQueue({storage:storage()},{});
 const receipt=await(await q.fetch(req({id:'later-gif',publishAt:comic.publishAt,text:'Reaction',gifAttachment:{provider:'GIPHY',gif_id:'abc'},gifReviewed:true,altText:'Reviewed reaction'}))).json();
 assert.equal(receipt.attachment,'GIF');assert.equal(receipt.mediaVerified,true);
});
test('every post-cutover image is a distinct reviewed Khan comic story',()=>{
 const queue=JSON.parse(readFileSync(new URL('./queue.json',import.meta.url),'utf8'));
 const urls=new Set();
 for(const p of queue.filter(p=>p.imageUrl&&Date.parse(p.publishAt)>=Date.parse(comic.publishAt))){
  assert.equal(p.visualStyle,'khan-comic-v1',p.id);assert.equal(p.mascot,'khan',p.id);assert.equal(p.storyReviewed,true,p.id);assert.ok(p.storyBeat?.trim(),p.id);
  assert.match(p.imageUrl,/\/media\/threads\/khan\/[^/?#]+\.(?:png|jpg|jpeg)$/);assert.ok(!urls.has(p.imageUrl),p.id);urls.add(p.imageUrl);
 }
});
