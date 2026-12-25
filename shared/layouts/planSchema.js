import { catalog } from './layout.js'
const integer = { type: 'integer' }
const str = { type: 'string' }
const fields = {
  op: {
    type: 'string',
    enum: [
      'move',
      'rotate',
      'remove',
      'add',
      'find_free_space',
      'place_relative',
      'measure_distance',
      'simulate_life',
      'verify_requirements',
    ],
  },
  id: str,
  target: str,
  near: str,
  key: { type: 'string', enum: Object.keys(catalog) },
  room: integer,
  side: { type: 'string', enum: ['left', 'right', 'above', 'below', 'front'] },
  gap: integer,
  dx: integer,
  dy: integer,
  x: integer,
  y: integer,
  angle: integer,
}
export const planSteps = {
  type: 'array',
  minItems: 1,
  maxItems: 12,
  items: { type: 'object', properties: fields, required: ['op'], additionalProperties: false },
}
export const planInstructions =
  '按依赖顺序生成 steps，最多12步，毫米为单位。move 用 id、dx、dy，rotate 用 id 和角度增量 angle，remove 用 id。add 用 key 和房间序号 room（从0开始，自动搜索空位）或 x,y。find_free_space 用 room 和 key 或 id 先搜索空位，随后 add 或 move 可复用。place_relative 用 id（已有）或 key（新增）和 near 参照ID、side、gap，不限制方向时省略 side。measure_distance 用 id,target。@last 表示本计划最后新增的家具。可接 simulate_life、verify_requirements。遵守所有明确数值和锁定限制，不能为了修复而删除、漏做或重复动作。'
export function validateSteps(steps) {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 12) throw Error('计划必须包含 1–12 步。')
  for (const step of steps) {
    if (!step || !fields.op.enum.includes(step.op)) throw Error('无法识别计划步骤。')
    for (const [k, v] of Object.entries(step)) {
      if (!Object.hasOwn(fields, k)) throw Error('未知计划参数。')
      const field = fields[k]
      if (
        (field.enum && !field.enum.includes(v)) ||
        (field.type === 'integer' && (!Number.isInteger(v) || Math.abs(v) > 24000)) ||
        (field.type === 'string' && (typeof v !== 'string' || !v.length || v.length > 128))
      )
        throw Error('计划参数无效，请检查单位和对象。')
    }
    const { op, id, key, near, dx, dy, x, y, angle, target } = step
    if (
      (op === 'move' &&
        (!id ||
          key ||
          (x == null) !== (y == null) ||
          (dx == null) !== (dy == null) ||
          (dx != null && x != null))) ||
      (op === 'add' && (!key || id || (x == null) !== (y == null))) ||
      (op === 'place_relative' && (!near || !!id === !!key)) ||
      (op === 'rotate' && (!id || angle == null)) ||
      (op === 'remove' && !id) ||
      (op === 'measure_distance' && (!id || !target))
    )
      throw Error('计划缺少必要参数或存在冲突。')
  }
  return steps
}
