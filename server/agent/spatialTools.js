import { validateDoor } from '../../shared/layouts/alignment.js'

const tool = (name,description,properties)=>({type:'function',function:{
  name,description,parameters:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},
}})
const check=tool('check_alignment','检查家具与门洞是否正对，询问和调整都先调用。',{
  subject:{type:'string',description:'家具 ID'},
  door:{type:'string',description:'指定门洞 ID，未限定的避门要求用 any'},
  quote:{type:'string',description:'仅引用本轮关于正对关系的连续原话'},
  expected:{type:'boolean',description:'要求避开为 false，要求正对或查询为 true'},
  query:{type:'boolean',description:'只询问不移动为 true，要求调整为 false'},
})
export const spatialPrompt = `
空间关系优先。涉及家具正对、对着、错开、避开门口时，必须调用 check_alignment，不得改用 floor_task。未指定门的避门需求用 any。入户门、大门用唯一 exterior=true 的门。即使同时要求通行优化也要检查正对。只查询时 query=true；“对着门不好”代表要求调整，query=false，expected=false。模型只声明目标，程序自行检查、求解和复核。普通操作调用 floor_task，必须用 unhandledRelations 列出未处理的空间关系，无遗漏时传 []。每轮只能调用一个工具。`

function reject(message) {
  throw Object.assign(new Error(message), {code:'SPATIAL_INPUT'})
}

export async function spatialTurn(messages,context,text,signal,ask,floorTool) {
  const {openings,furniture}=context
  const schema=floorTool.function.parameters
  const regular=tool('floor_task',floorTool.function.description,{
    ...schema.properties,
    unhandledRelations:{type:'array',items:{type:'string'},description:'所有未处理的空间关系，没有则传空数组'},
  })
  regular.function.parameters.required=[...schema.required,'unhandledRelations']
  signal?.throwIfAborted()
  const first=await ask(messages,true,signal,[check,regular])
  signal?.throwIfAborted()
  const calls=first.tool_calls||[]
  if (!calls.length && context.reference?.error)
    reject('请在图上选中家具，或说清房间和家具名称，再继续操作。')
  if (!calls.length) reject('模型未提供可核验操作，请明确家具和目标。')
  const [call]=calls
  if (calls.length!==1 || !call.id || typeof call.id!=='string') reject('请一次指定一个空间目标。')
  let args
  try { args=JSON.parse(call.function.arguments) } catch { reject('模型未返回有效的工具参数。') }
  if (!args || typeof args!=='object') reject('模型未返回有效的工具参数。')
  if (call.function.name==='floor_task') {
    const {unhandledRelations,...intent}=args
    if (!Array.isArray(unhandledRelations) || unhandledRelations.length)
      reject('存在未核验的空间要求，已保留原图，请单独说明空间目标。')
    // Legacy edits cannot declare a relationship with a door. Do not accept
    // an empty self-report when the request explicitly names that landmark.
    if (text.replaceAll('专门','').replaceAll('部门','').includes('门') && intent.action!=='simulate')
      reject('本次操作没有核验门洞要求，已保留原图，请明确要检查的家具和门。')
    return {response:{tool_calls:[{...call,function:{...call.function,arguments:JSON.stringify(intent)}}]}}
  }
  if(call.function.name!=='check_alignment') reject('模型未返回支持的空间工具。')
  const {query,...goal}=args
  const {subject,door,quote,expected}=goal
  if (!Array.isArray(furniture) || !furniture.some(f=>f.id===subject) ||
      typeof query!=='boolean' || typeof expected!=='boolean' || typeof subject!=='string' ||
      typeof quote!=='string' || quote.trim().length<2 || !text.includes(quote) ||
      Object.keys(goal).length!==4 || !Array.isArray(openings) || openings.length>60)
    reject('无法核对空间目标，请明确家具和门。')
  validateDoor(openings,door,text)
  return {spatial:{goal,query}}
}
