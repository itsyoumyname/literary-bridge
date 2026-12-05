// 文桥 Literary Bridge · 模式探测接口
// 前端通过它判断当前是「示例模式」还是「AI 实时分析模式」。

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const LIVE = Boolean(
    (process.env.LLM_API_BASE || '').trim() &&
    (process.env.LLM_API_KEY || '').trim() &&
    (process.env.LLM_MODEL || '').trim()
  );
  res.status(200).json({ mode: LIVE ? 'live' : 'demo', model: LIVE ? process.env.LLM_MODEL : '' });
}
