import {catalog,change,describe,rooms,blocked} from './layout.js'

const tools=[
  {name:'get_layout',description:'读取当前房间、家具坐标、禁放区和可添加的家具。每轮先调用。',parameters:{type:'object',properties:{}}},
  {name:'edit_layout',description:'一次提交本轮全部改动，失败则全部未生效。move 用 dx,dy 相对移动或 x,y 指定绝对中心；rotate 用 angle 表示顺时针增量；remove 用 id；add 用 key,x,y,angle。',parameters:{
    type:'object',properties:{actions:{type:'array',items:{type:'object',properties:{
      op:{type:'string',enum:['add','remove','move','rotate']},id:{type:'string'},key:{type:'string',enum:Object.keys(catalog)},
      ...Object.fromEntries(['x','y','dx','dy','angle'].map(k=>[k,{type:'integer'}]))
    },required:['op']}}},required:['actions']
  }}
].map(fn=>({type:'function',function:fn}))

const prompt=`你是智居，中文住宅家具布局助手。每轮先用get_layout了解当前真实状态。只调整可编辑家具，墙门窗厨卫固定。坐标单位毫米，向右和向下为正，1厘米=10毫米，角度单位度。box和房间为[左,上,右,下]，x,y是含旋转后家具中心，0°朝下。通道和卫生间不可放置。尽量留出通道，避开门、橱柜和其他家具。沙发前方指沙发朝向的一侧。用户给目标但没给坐标时，自主计算并提交可行方案，不要只给建议。未经要求不增删，不改其他家具。明确指定距离或方向时严格遵守，若无法执行说明原因并询问；自由选位冲突时换位置重试。多件变更一次提交。成功后系统自动结束本轮。对象歧义时优先使用当前选中家具或最近对话，否则询问。仅在不需修改或无法完成时用短句回答，不得虚构操作成功。`

async function deepseek(messages){
  if(!process.env.DEEPSEEK_API_KEY)throw Error('请在服务端配置 DEEPSEEK_API_KEY')
  const response=await fetch('https://api.deepseek.com/chat/completions',{
    method:'POST',signal:AbortSignal.timeout(35000),
    headers:{Authorization:'Bearer '+process.env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({model:process.env.DEEPSEEK_MODEL||'deepseek-flash',messages,tools,temperature:0.1,max_tokens:1200,thinking:{type:'disabled'}})
  })
  if(!response.ok)throw Error('DeepSeek 请求失败（'+response.status+'），请检查服务端密钥、额度和模型配置')
  const msg=(await response.json()).choices?.[0]?.message
  if(!msg)throw Error('模型未返回消息，请重试')
  return msg
}

export async function chat(list,history,text,selected,emit,ask=deepseek){
  const messages=[{role:'system',content:prompt},...history.slice(-10),{role:'user',content:text+'\n当前选中 id：'+(list.find(i=>i.id===selected)?.id||'无')}]
  let read=false
  for(let round=0;round<5;round++){
    const msg=await ask(messages)
    if(!msg.tool_calls?.length)return {next:list,log:[],reply:msg.content||'请补充家具和希望调整的位置。'}
    messages.push(msg)
    const edits=[]
    let error
    for(const call of msg.tool_calls){
      let result
      try{
        if(call.function.name==='get_layout'){
          read=true
          result={rooms,blocked,items:list.map(describe),catalog:Object.entries(catalog).map(([key,[name,,width,height]])=>({key,name,width,height}))}
          emit({step:'已读取户型 · '+list.length+' 件家具',tool:'get_layout'})
        }else if(call.function.name==='edit_layout'&&read){
          const {actions}=JSON.parse(call.function.arguments)
          edits.push(...actions)
        }else throw Error('请先调用 get_layout')
      }catch(e){error=e.message}
      messages.push({role:'tool',tool_call_id:call.id,content:JSON.stringify(result||{error})})
    }
    if(edits.length&&!error){
      try{
        const {next,log}=change(list,edits)
        emit({step:'已通过边界与重叠检查',tool:'edit_layout',actions:edits})
        const verbs={move:'移动',rotate:'旋转',add:'添加',remove:'移除'}
        const reply=log.map(i=>verbs[i.op]+i.name+(i.op==='remove'?'':i.op==='rotate'?'至 '+i.angle+'°':'至 ('+i.x+', '+i.y+') mm')).join('，')+'。'
        return {next,log,reply}
      }catch(e){error=e.message}
    }
    if(error){
      emit({step:'未应用 · '+error,tool:'校验',failed:true})
      for(const m of messages.slice(-msg.tool_calls.length))m.content=JSON.stringify({error})
    }
  }
  throw Error('未找到可行方案，布局未改变。请换一个位置或缩短距离。')
}
