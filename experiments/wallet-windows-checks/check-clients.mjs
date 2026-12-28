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
for(const client of clients){
 const model=await startModel();
 let added=false;
 try{
 const launch=process.argv[2]?[resolve(process.argv[2])]:[process.execPath,resolve('dist/agent.js')];
 console.log('begin',client.name,client.version);
 await client.add(launch);added=true;
 const listed=await client.list();
 assert.ok(listed.includes('youknow'));
 model.plan([{tool:'get_rules'},{tool:'list_rounds',input:()=>({phase:'closed'})},{tool:'get_round',input:r=>({round:parse(r[1]).rounds[0].round})}]);
 await client.session(model.url);
 const {tools,results}=model.seen();
 console.log(client.name,tools,results.length,results.map(s=>s.includes('market_unavailable')?'unavailable':s.length));
 assert.deepEqual(tools,['get_round','get_rules','list_rounds']);
 const [rules,page,detail]=results.map(parse);
 assert.ok(rules && !rules.error);
 assert.equal(page.rounds[0].round,detail.round);
 console.log(client.name,'pass',detail.round);
 }catch(e){console.log(client.name,'FAIL',String(e).slice(0,370));process.exitCode=1}
 finally{
 model.stop();
 if(added){await client.remove(); console.log(client.name,'removed');}
 }
}
