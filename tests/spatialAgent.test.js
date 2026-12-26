import test from 'node:test'
import assert from 'node:assert/strict'
import { presets } from '../src/layouts/floorPresets.js'
import { customSource } from '../shared/layouts/customPlan.js'
import { envelope } from '../shared/layouts/geometry.js'
import { diningIssues } from '../shared/layouts/dining.js'
import { requirements, verifyRequirements } from '../shared/layouts/validator.js'
import { alignment, openings, alignmentRules, measureAlignment } from '../shared/layouts/alignment.js'
import { solveLayout } from '../src/layouts/solveLayout.js'
import { floorIntent } from '../server/agent/agent.js'

const plan=customSource({...presets[1],furniture:[
  ['六人餐桌',580,5450,900,1800,false],
  ...[100,1530].flatMap(x=>[5525,6125,6725].map(y=>['餐椅',x,y,400,450,false])),
  ['餐椅',2080,6125,400,450,false],['茶几',940,4880,1050,550,false],['沙发',670,3680,1600,850,false],
  ['双人床',80,1350,2000,1600,false],['衣柜',3820,80,600,1500,false],['单人床',4970,675,900,1900,false],
  ['书桌',7040,80,1200,600,false],['衣柜',7720,2120,1200,600,false]
]}).plan
const settings={scene:'daily',width:650}
const context={openings:openings(plan),wallBoxes:plan.walls.map(w=>envelope([w])),
  furniture:plan.furniture.map(f=>({id:f.id,name:f.name,box:envelope(f.parts)}))}
const goal={quote:'餐桌不能对着入户门',subject:'item0',door:'door0',expected:false}
const rules=alignmentRules(plan,goal.quote,goal,requirements(goal.quote,plan,{id:'item0'}))
const call=(name,args)=>({tool_calls:[{id:'abc',type:'function',function:{name,arguments:JSON.stringify(args)}}]})

test('wall strips, touching edges, vertical openings and unknown targets',()=>{
  const doors=[{id:'d',horizontal:true,line:0,start:0,end:100}]
  const box=[[10,50,90,80]]
  const check=walls=>alignment(box,doors,walls,'any')[0].overlapMm
  assert.equal(check([]),80)
  assert.equal(check([[20,10,40,20],[30,20,50,30]]),50)
  assert.equal(check([[0,10,100,20]]),0)
  assert.equal(alignment([[100,10,110,20]],doors,[],'d')[0].aligned,false)
  assert.equal(alignment(box,[{...doors[0],horizontal:false}],[],'d')[0].overlapMm,30)
  assert.throws(()=>measureAlignment(plan,'item0','wrong'))
  assert.throws(()=>alignmentRules(plan,'别的请求',goal))
})

test('seven chairs stay usable and all daily routes remain reachable after moving off the entrance axis',()=>{
  assert.equal(measureAlignment(plan,'item0','door0')[0].overlapMm,580)
  assert.equal(verifyRequirements(plan,plan,rules,settings).passed,false)
  const run=solveLayout(plan,settings,{goal:rules.at(-1),rules})
  assert.ok(run.alternatives.length,run.blocked)
  for(const row of run.alternatives){
    assert.equal(row.stats.passed,7)
    assert.equal(row.plan.furniture.length,plan.furniture.length)
    assert.deepEqual(diningIssues(row.plan),[])
    assert.ok(verifyRequirements(plan,row.plan,rules,settings).passed)
    assert.equal(measureAlignment(row.plan,'item0','door0')[0].aligned,false)
    assert.deepEqual(row.plan.furniture.slice(8),plan.furniture.slice(8))
  }
  assert.equal(verifyRequirements(plan,plan,rules,settings).passed,false)
  assert.equal(solveLayout(plan,settings,{goal:rules.at(-1),rules:[...rules,{type:'lock',id:'item0'}]}).alternatives.length,0)
})

test('model chooses tools, including mixed optimization requests, with a single validated goal',async()=>{
  for(const quote of ['餐桌不要对着门','餐桌不能对着门','家里有老人，帮我优化一下，餐桌避开门']){
    const target={...goal,quote,door:'any'}
    const data=await floorIntent(quote,{...context,review:{routes:[{}]}},undefined,async(messages,read,signal,tools)=>{
      assert.equal(tools[0].function.name,'check_alignment')
      return call('check_alignment',{...target,query:false})
    })
    assert.deepEqual(data.spatial.goal,target)
  }
  await assert.rejects(floorIntent(goal.quote,context,AbortSignal.abort(),async()=>assert.fail()))
  await assert.rejects(floorIntent(goal.quote,context,undefined,async()=>call('check_alignment',{...goal,door:'door1',query:false})))
  const query=await floorIntent(goal.quote,context,undefined,async()=>call('check_alignment',{...goal,query:true}))
  assert.ok(query.spatial.query)
})

test('worker preserves all-door scope and a separate entrance trial can be confirmed',async()=>{
  const old=globalThis.self
  let result
  globalThis.self={postMessage:msg=>{
    if(msg.error) throw Error(msg.error)
    if(msg.result) result=msg.result
  }}
  try{
    await import('../src/layouts/floorWorker.js')
    for(const door of ['any','door0']){
      const target={...rules.at(-1),door}
      const constraints=[target,{type:'diningAccess',quote:'拉椅空间'}]
      self.onmessage({data:{plan,settings,custom:true,rules:constraints,limits:{action:'solve_layout',goal:target}}})
      if(door==='any'){
        assert.equal(result.alternatives.length,0)
        assert.ok(result.offerEntrance)
      } else {
        assert.equal(result.alternatives.length,3)
        const row=result.alternatives[0]
        assert.ok(verifyRequirements(plan,row.plan,constraints,settings).passed)
        assert.equal(row.stats.passed,7)
        const changed={...row.plan,furniture:[plan.furniture[0],...row.plan.furniture.slice(1)]}
        assert.equal(verifyRequirements(plan,changed,constraints,settings).checks[1].status,'fail')
      }
    }
  }finally{
    if(old===undefined)delete globalThis.self
    else globalThis.self=old
  }
})

test('unguarded responses, omissions, and incorrect entrance bindings fail closed',async()=>{
  const run=msg=>floorIntent(goal.quote,context,undefined,async()=>msg)
  for(const msg of [{content:'已避开'}, call('floor_task',{action:'optimize'}),call('floor_task',{action:'optimize',unhandledRelations:[]}),
    call('floor_task',{action:'move',unhandledRelations:[goal.quote]}),
    call('check_alignment',{...goal,door:'door1',query:false})])
    await assert.rejects(run(msg),{code:'SPATIAL_INPUT'})
  assert.deepEqual((await floorIntent('优化布局',context,undefined,async()=>call('floor_task',{action:'optimize',unhandledRelations:[]}))).intent,{action:'optimize'})
})

test('short quotes only supersede the matching obligation and a revised goal replaces its predecessor',()=>{
  const short={...goal,quote:'不能对着入户门'}
  const extra={type:'unknown',quote:'确保安全'}
  const rules=alignmentRules(plan,goal.quote+'，确保安全',short,[...requirements(goal.quote,plan,{id:'item0'}),extra])
  assert.deepEqual(rules.map(r=>r.type),['unknown','alignment'])
  assert.equal(rules[0],extra)
  const revised=alignmentRules(plan,'正对入户门',{...goal,quote:'正对入户门',expected:true},rules)
  assert.equal(revised.length,2)
  assert.equal(revised.at(-1).expected,true)
  assert.match(solveLayout(plan,settings,{goal:revised.at(-1),rules:revised.slice(1)}).blocked,/已满足/)
})

test('both group word orders bind every seat, locked chairs prevent the trial',async()=>{
  const {groupTranslation}=await import('../shared/layouts/validator.js')
  for(const text of ['餐桌和所有餐椅一起右移 30 厘米','把所有餐椅和餐桌一起右移30厘米']){
    const moves=groupTranslation(text,plan)
    assert.equal(moves.length,8)
    assert.ok(moves.every(m=>m.dx===300 && !m.dy))
  }
  assert.match(solveLayout(plan,settings,{goal:rules.at(-1),rules:[...rules,{type:'lock',id:'item2'}]}).blocked,/餐椅.*锁定/)
})

test('C1 protects daily and other routes even with an empty custom trip',async()=>{
  const {readFileSync}=await import('node:fs')
  const base=customSource(JSON.parse(readFileSync(new URL('../docs/spatial-check/C1.json',import.meta.url)))).plan
  const target={...rules.at(-1),door:'any'}
  const run=solveLayout(base,{scene:'custom',width:650},{goal:target,rules:[target]})
  const best=run.alternatives[0]
  assert.ok(best,run.blocked)
  assert.ok(run.routesToKeep.length>=7)
  const {simulateFloor}=await import('../shared/simulation/floorSimulation.js')
  assert.equal(simulateFloor(best.plan,settings).passed,7)
  assert.deepEqual(diningIssues(best.plan),[])
  assert.equal(measureAlignment(best.plan,target.id,'any').some(r=>r.aligned),false)
  const protection={type:'preserveAccess',paths:run.routesToKeep}
  assert.ok(verifyRequirements(base,best.plan,[target,protection],settings).passed)
  const damaged={...best.plan,furniture:[...best.plan.furniture,{id:'extra',name:'箱子',parts:[[[3200,5500],[3400,5500],[3400,5700],[3200,5700]]]}]}
  assert.equal(verifyRequirements(base,damaged,[protection],settings).checks.at(-1).status,'fail')
})

test('adding a chair considers positions around an existing dining table',async()=>{
  const {furnish}=await import('../src/layouts/furnish.js')
  const base=customSource({...presets[1],furniture:[['餐桌',4300,5600,900,1400,false],['餐椅',3800,6000,400,450,false],['餐椅',5300,6000,400,450,false]]}).plan
  const result=furnish(base,settings,{action:'furnish',items:[{name:'餐椅',room:0,width:450,depth:480,wall:'any'}]})
  assert.equal(result.alternatives[0].plan.furniture.length,4)
  assert.deepEqual(diningIssues(result.alternatives[0].plan),[])
})

test('no table still permits an independent chair and ambiguity yields clarification',async()=>{
  const {furnish}=await import('../src/layouts/furnish.js')
  const base=customSource(presets[1]).plan
  const result=furnish(base,settings,{action:'furnish',items:[{name:'餐椅',room:0,width:450,depth:480,wall:'any'}]})
  assert.equal(result.alternatives[0].plan.furniture.length,1)
  await assert.rejects(floorIntent('把床往左移20厘米',{...context,reference:{error:'请选择'}},undefined,
    async()=>({content:'请问是哪张床？'})),/选中家具/)
  const data=await floorIntent('专门优化一下客厅',context,undefined,
    async()=>call('floor_task',{action:'optimize',unhandledRelations:[]}))
  assert.equal(data.intent.action,'optimize')
})

test('blocked A1 and A5 never shorten or partially apply the requested translation',async()=>{
  const {groupTranslation}=await import('../shared/layouts/validator.js')
  const {runAgentPlan}=await import('../shared/planning/planner.js')
  const base=customSource({...presets[1],furniture:[['沙发',300,3900,1600,850,false],['餐桌',4400,5600,900,1400,false],['餐椅',3900,6000,400,450,false],['餐椅',5450,6000,400,450,false],['书柜',6100,6000,350,450,false]]}).plan
  const original=JSON.stringify(base)
  for(const text of ['沙发往左移50厘米','餐桌和所有餐椅一起右移30厘米']){
    const steps=groupTranslation(text,base) || [{op:'move',id:'item0',dx:-500,dy:0}]
    await assert.rejects(runAgentPlan({base,steps,settings,custom:true,text,rules:requirements(text,base,{})}))
    assert.equal(JSON.stringify(base),original)
  }
})
