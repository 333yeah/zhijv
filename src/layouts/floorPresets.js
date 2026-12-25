// Bedrooms share a corridor. Kitchen and bathroom open onto the common area.
function apartment(count, width, height) {
  const bay = width / count
  const y = 3600
  const walls = [
    [0, y, width, y],
    [width - 2400, y, width - 2400, height],
    [width - 2400, y + 2100, width, y + 2100],
  ]
  const doors = [
    [900, height, 1950, height],
    [width - 2400, y + 650, width - 2400, y + 1600],
    [width - 2400, height - 1650, width - 2400, height - 550],
  ]
  const windows = [[0, y + 1500, 0, y + 2900]]
  const rooms = [
    ['客餐厅', (width - 2400) / 2, y + 2000],
    ['卫生间', width - 1200, y + 1100],
    ['厨房', width - 1200, height - 1100],
  ]
  for (let i = 0; i < count; i++) {
    const x = bay * i
    windows.push([x + bay / 2 - 700, 0, x + bay / 2 + 700, 0])
    if (i) walls.push([x, 0, x, y])
    const start = count === 1 ? 1700 : i === count - 1 ? x + 150 : x + bay - 1250
    doors.push([start, y, start + 1000, y])
    rooms.push([['主卧', '次卧', '儿童房'][i], Math.round(x + bay * 0.58), 2450])
  }
  return {
    format: 'zhijv-floor',
    version: 1,
    unit: 'mm',
    name: ['一居室', '两居室', '三居室'][count - 1],
    width,
    height,
    thickness: 150,
    walls,
    doors,
    windows,
    rooms,
    furniture: [],
  }
}
export const presets = [apartment(1, 6000, 8000), apartment(2, 9000, 8500), apartment(3, 12000, 9000)]
