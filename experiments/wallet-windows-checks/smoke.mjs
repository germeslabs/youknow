import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const c=new Client({name:'read-test',version:'1'},{versionNegotiation:{mode:'auto'}});
const transport=new StdioClientTransport({command:process.argv[2]??process.execPath,args:process.argv[2]?[]:[resolve('dist/agent.js')],env:{SystemRoot:process.env.SystemRoot},stderr:'inherit'});
try{
await c.connect(transport);
const tools=(await c.listTools()).tools.map(t=>t.name);
console.log({tools});
assert.deepEqual(tools,['get_rules','list_rounds','get_round']);
async function read(name,args={}){
 const result=await c.callTool({name,arguments:args});
 if(result.isError)throw new Error(name+': '+result.content[0].text.slice(0,165));
 assert.deepEqual(JSON.parse(result.content[0].text),result.structuredContent);
 return result.structuredContent;
}
const rule=await read('get_rules'); console.log('rules fields',Object.keys(rule));
for(const phase of ['open','closed']){
 const p=await read('list_rounds',{phase});
 console.log(phase,p.rounds.length,'cursor',!!p.nextCursor);
 if(p.rounds.length){
 const ref=p.rounds[0].round;
 const detail=await read('get_round',{round:ref});
 assert.equal(detail.round,ref);
 console.log('round',ref,detail.phase,detail.entryCount);
 }
 if(p.nextCursor){const q=await read('list_rounds',{cursor:p.nextCursor});console.log('page2',q.rounds.length)}
}
}finally{await c.close()}
