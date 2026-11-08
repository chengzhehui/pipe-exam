export const devHost='0.0.0.0'
export function devPorts(env=process.env) {
  const web=Number(env.EXAM_DEV_WEB_PORT || 8117),api=Number(env.EXAM_DEV_API_PORT || 8118)
  if (![web,api].every(n=>Number.isInteger(n) && n>=1 && n<=65535) || web===api)throw new Error('Invalid development ports')
  return {web,api}
}
