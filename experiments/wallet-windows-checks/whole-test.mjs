import {startModel} from './model.ts';
import {agentClients} from './local-clients.ts';
import {join,resolve} from 'node:path';
import {mkdirSync,mkdtempSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const home=mkdtempSync(join(tmpdir(),'yk-readonly-'));
const work=join(home,'work');
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(Path|SystemRoot|SystemDrive|windir|ComSpec|PATHEXT|TEMP|TMP|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i.test(k)));
Object.assign(env,{HOME:home,USERPROFILE:home,CODEX_HOME:join(home,'.codex'),CLAUDE_CONFIG_DIR:home,APPDATA:join(home,'AppData/Roaming'),LOCALAPPDATA:join(home,'AppData/Local'),NO_PROXY:'127.0.0.1,localhost',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1'});
for(const path of [work,env.CODEX_HOME,env.APPDATA,env.LOCALAPPDATA])mkdirSync(path,{recursive:true});
const clients=agentClients('C:/nvm4w/nodejs',work,env);
const parse=s=>JSON.parse(s.slice(s.indexOf('{')));

import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import net from 'node:net';
const dir=resolve('../yk-tools-1227/whole-unpacked');
const file=join(home,'.youknow','wallet.json');
let app,profile;
const stop=async()=>{if(!app||app.exitCode!==null||app.signalCode!==null)return;const exited=once(app,'exit');app.kill();await exited;};
const start=async()=>{
 app=spawn(join(dir,'youknow-wallet.exe'),[],{env,cwd:work,windowsHide:true,stdio:'ignore'});
 for(let i=0;i<120;i++){
 await sleep(300);
 if(app.exitCode!==null)throw Error('App exit '+app.exitCode);
 if(!existsSync(file))continue;
 const config=JSON.parse(readFileSync(file,'utf8'));
 const next=config.installationId+'-'+config.profileId;
 if(profile)assert.equal(profile,next);profile=next;
 const connected=await new Promise(resolve=>{
 const sock=net.createConnection('\\\\.\\pipe\\youknow-wallet-'+config.installationId);
 sock.once('connect',()=>{sock.destroy();resolve(true)});sock.once('error',()=>resolve(false));
 });
 if(connected)return;
 }
 throw Error("Application failed to initialize isolated profile");
}
try{
 await start();
 for(const client of clients){
 const model=await startModel();let added=false;
 try{
 await client.add([join(dir,'youknow-wallet-agent.exe'),'--profile',profile]);added=true;
 model.plan([{tool:'get_rules'},{tool:'list_rounds',input:()=>({phase:'closed'})},{tool:'get_round',input:r=>({round:parse(r[1]).rounds[0].round})},{tool:'get_wallet'}]);
 await client.session(model.url);
 const first=model.seen();
 assert.deepEqual(first.tools,['buy_forecast','get_purchase_status','get_round','get_rules','get_wallet','list_rounds','open_forecast','setup_wallet']);
 const [rules,page,detail,state]=first.results.map(parse);
 assert.ok(rules.buyer); assert.equal(page.rounds[0].round,detail.round);
 console.log(client.name,'reads',detail.round,'get_wallet',state.state??state.error?.code,'canBuy',state.canBuy);
 if(!state.error){assert.equal(state.canBuy,false);assert.equal(state.address,null);assert.equal(state.checks.signature,false);assert.equal(state.state,'unconfigured')}
 else{assert.ok(['wallet_not_configured','storage_unavailable','isolation_unverified'].includes(state.error.code))}
 model.plan([{tool:'setup_wallet'},{tool:'list_rounds',input:()=>({phase:'closed'}),before:stop},{tool:'setup_wallet'},{tool:'setup_wallet',before:start}]);
 await client.session(model.url);
 const {tools,results}=model.seen();
 const values=results.map(parse);
 console.log(client.name,tools,values.map(v=>v.state??v.error?.code??v.rounds?.length));
 assert.deepEqual(tools,first.tools);
 assert.match(values[0].state,/^(unconfigured|blocked)$/);assert.ok(values[1].rounds.length);
 assert.equal(values[2].error.code,'service_unavailable');assert.equal(values[3].state,values[0].state);
 console.log(client.name,'restart PASS');
 }catch(e){console.log(client.name,'FAIL',String(e).slice(0,180));process.exitCode=1}
 finally{model.stop();if(added) await client.remove();}
 }
}finally{await stop()}

