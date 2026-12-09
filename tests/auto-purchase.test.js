import {test} from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'auto-purchase-'));
for(const name of ['marks','tickets','auto-tickets']) {
 const source=readFileSync(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText.replace(/from ['"]\.\/(tickets|marks)['"]/g, 'from "./$1.mjs"');
 writeFileSync(join(dir,name+'.mjs'),js);
}
const {autoTickets, LEGACY_AUTO_RULES}=await import(pathToFileURL(join(dir,'auto-tickets.mjs')));
rmSync(dir,{recursive:true});
const horses=[1,2,3,4].map(num=>({num,name:String(num),waku:null,jockey:''}));
const marks={'1':'◎','2':'○','3':'▲','4':'△'};
test('auto-purchase: default 3000, common rules, canonical keys',()=>{
 const tickets=autoTickets(horses,marks,3000);
 assert.deepEqual(tickets.map(t=>t.betPt),[1500,300,300,300,200,200,200]);
 assert.deepEqual(tickets.map(t=>t.combo),['1','1-2','1-3','1-4','1-2','1-3','1-4']);
});
test('incomplete marks clear buys; changed marks replace; all types preserve original combo formats',()=>{
 assert.deepEqual(autoTickets(horses,{},3000),[]);
 assert.deepEqual(autoTickets(horses,{'1':'◎'},3000),[{ticketType:'win',combo:'1',betPt:1500}]);
 assert.deepEqual(autoTickets(horses,marks,3000,null),[]);
 assert.deepEqual(autoTickets(horses,marks,3000,LEGACY_AUTO_RULES).map(t=>t.betPt),[600,600,600,400,400,400]);
 assert.equal(autoTickets(horses,{'1':'◎','2':'○'},3000).length,3);
 for(const [type,count] of [['win',1],['place',1],['quinella',3],['wide',3],['exacta',3],['trio',3],['trifecta',6]]){
  const result=autoTickets(horses,marks,3000,{[type]:100});assert.equal(result.length,count);
  if(['exacta','trifecta'].includes(type))assert.ok(result.every(t=>t.combo.startsWith('1>')));
 }
 assert.throws(()=>autoTickets(horses,marks,3000,{wide:99}));
 assert.throws(()=>autoTickets(horses,{'1':'◎','9':'△'},3000));
});
