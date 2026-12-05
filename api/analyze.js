// 文桥 Literary Bridge · 云端分析接口（Vercel Serverless Function）
// 依赖的环境变量（在 Vercel 项目 Settings → Environment Variables 中配置）：
//   LLM_API_BASE / LLM_MODEL / LLM_API_KEY（OpenAI 兼容接口，密钥只存在云端，绝不写入代码）
// 未配置时返回示例模式提示；示例模式下前端完全本地渲染，不依赖本接口。

export const maxDuration = 60;

const CFG = {
  apiBase: (process.env.LLM_API_BASE || '').trim(),
  apiKey: (process.env.LLM_API_KEY || '').trim(),
  model: (process.env.LLM_MODEL || '').trim()
};
const LIVE = Boolean(CFG.apiBase && CFG.apiKey && CFG.model);

const DEMO_NOTICE =
  '云端还未配置 AI Key：目前可体验 5 个内置示例（界面已标注为预置示例数据）。配置方法见项目 README。';

const SYSTEM_PROMPT = [
  '你是「文桥 Literary Bridge」的跨语言跨文化理解引擎。用户给你一段文本和目标语言，请完成：',
  '1. 检测源语言，翻译成目标语言：准确、自然，尽量保留语气、情感与修辞。',
  '2. 找出文本中"无法完整直译"的表达（文化典故、习惯语、客套、委婉、双关、时代情绪等），每条放入 untranslatables。',
  '3. 对每条缺口严格回答五问：字面直译(literal)、为什么难译(why_hard)、文化背景(cultural_background)、直译损失(loss)、如何向目标文化读者解释(how_to_explain)。',
  '4. 评估语义成分在翻译后的存活度 survival（0-100 整数），至少包含：字面信息、语气情感、文化含义、言外之意；可按文本增删（如修辞美感、礼貌层级、幽默感），每项给一句 note。并给出整体有效传输率 loss_score（0-100）。',
  '5. 用一两句描述目标文化读者读到译文时脑中的版本 reader_view。',
  '6. 若文本属于邮件、聊天等社交语境，给一条得体的回复建议 reply_suggestion；否则为 null。',
  '硬性要求：',
  '- 忠于原作，不美化、不增删原意。',
  '- 文化背景只写有依据的内容；没有把握时 evidence 写"依据不足"，不得编造典故、作者或史实。',
  '- 不要把一种文化表达强行等同于另一种文化的词；如需近似对照，必须同时说明差异。',
  '- 只输出严格的 JSON 对象，不要 markdown 代码块，不要任何解释文字。schema：',
  '{"detected_language":"","translation":"","loss_score":0,"components":[{"name":"","survival":0,"note":""}],"untranslatables":[{"quote":"","literal":"","why_hard":"","cultural_background":"","loss":"","how_to_explain":"","evidence":"可靠|部分可靠|依据不足"}],"reader_view":"","reply_suggestion":null}'
].join('\n');

function userPrompt(text, target) {
  return '目标语言：' + target + '\n待分析文本：\n"""\n' + text + '\n"""';
}

function extractJSON(raw) {
  let t = String(raw).trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a === -1 || b <= a) throw new Error('模型输出中没有 JSON');
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch (e) {
    throw new Error('模型输出的 JSON 无法解析');
  }
}

function s(v) { return typeof v === 'string' ? v.trim() : ''; }

function clamp(n, lo, hi) {
  n = Math.round(Number(n));
  if (!isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function normalize(a) {
  if (!a || typeof a !== 'object') throw new Error('模型输出不是 JSON 对象');
  const translation = s(a.translation);
  if (!translation) throw new Error('模型未返回译文');
  const components = Array.isArray(a.components)
    ? a.components.map(function (c) {
        return { name: s(c && c.name) || '语义成分', survival: clamp(c && c.survival, 0, 100), note: s(c && c.note) };
      })
    : [];
  const untranslatables = Array.isArray(a.untranslatables)
    ? a.untranslatables.map(function (u) {
        return {
          quote: s(u && u.quote),
          literal: s(u && u.literal),
          why_hard: s(u && u.why_hard),
          cultural_background: s(u && u.cultural_background),
          loss: s(u && u.loss),
          how_to_explain: s(u && u.how_to_explain),
          evidence: s(u && u.evidence) || '依据不足'
        };
      })
    : [];
  return {
    detected_language: s(a.detected_language),
    translation: translation,
    loss_score: clamp(a.loss_score, 0, 100),
    components: components,
    untranslatables: untranslatables,
    reader_view: s(a.reader_view),
    reply_suggestion: s(a.reply_suggestion) || null
  };
}

async function callLLM(text, target) {
  const url = CFG.apiBase.replace(/\/+$/, '') + '/chat/completions';
  const payload = {
    model: CFG.model,
    temperature: 0.3,
    max_tokens: 2500,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt(text, target) }
    ]
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + CFG.apiKey },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(50000)
  });
  if (!res.ok) {
    const t = await res.text().catch(function () { return ''; });
    throw new Error('接口返回 ' + res.status + (t ? '：' + t.slice(0, 200) : ''));
  }
  const data = await res.json();
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';
  if (!content) throw new Error('模型返回为空');
  return normalize(extractJSON(content));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ mode: 'error', message: '请使用 POST 请求。' });
  }
  if (!LIVE) {
    return res.status(200).json({ mode: 'demo', demoOnly: true, message: DEMO_NOTICE });
  }

  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 100000) {
        return res.status(413).json({ mode: 'error', message: '请求内容过大。' });
      }
      chunks.push(chunk);
    }
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
    catch (e) { return res.status(400).json({ mode: 'error', message: '请求格式错误。' }); }

    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const target = typeof body.target === 'string' && body.target ? body.target : '自动（译成另一侧语言）';

    if (!text) return res.status(400).json({ mode: 'error', message: '请先输入或点选一段文字。' });
    if (text.length > 2000) return res.status(400).json({ mode: 'error', message: '文本超过 2000 字上限，请拆分后再试。' });

    const analysis = await callLLM(text, target);
    return res.status(200).json({ mode: 'live', analysis: analysis });
  } catch (err) {
    return res.status(502).json({
      mode: 'error',
      message: 'AI 调用失败：' + (err && err.message ? err.message : '未知错误')
    });
  }
}
