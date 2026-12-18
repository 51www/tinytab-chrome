/**
 * sites.js —— 内置站点库（本地数据，不联网）
 * 用途：添加链接时按站点名检索，一次补全名称 + 网址。
 * 字段：name 显示名 / url / kw 拼音与关键词（用于模糊匹配）
 */

export const SITES = [
  /* 开发 */
  { name: 'GitHub', url: 'https://github.com', kw: 'github gh 代码 托管 git' },
  { name: 'GitLab', url: 'https://gitlab.com', kw: 'gitlab 代码 托管' },
  { name: 'Gitee 码云', url: 'https://gitee.com', kw: 'gitee mayun 码云 国内 git' },
  { name: 'Stack Overflow', url: 'https://stackoverflow.com', kw: 'stackoverflow so 问答 报错' },
  { name: 'MDN', url: 'https://developer.mozilla.org/zh-CN/', kw: 'mdn 前端 文档 web api' },
  { name: 'npm', url: 'https://www.npmjs.com', kw: 'npm 包 node 依赖' },
  { name: 'PyPI', url: 'https://pypi.org', kw: 'pypi python 包 pip' },
  { name: 'Docker Hub', url: 'https://hub.docker.com', kw: 'docker hub 镜像 容器' },
  { name: 'Hacker News', url: 'https://news.ycombinator.com', kw: 'hn hackernews 技术 新闻' },
  { name: 'V2EX', url: 'https://www.v2ex.com', kw: 'v2ex 社区 程序员' },
  { name: '掘金', url: 'https://juejin.cn', kw: 'juejin 掘金 前端 后端 社区' },
  { name: 'SegmentFault', url: 'https://segmentfault.com', kw: 'sf 思否 segmentfault 问答' },
  { name: 'CSDN', url: 'https://www.csdn.net', kw: 'csdn 博客 中文' },
  { name: '博客园', url: 'https://www.cnblogs.com', kw: 'cnblogs 博客园 .net' },
  { name: 'InfoQ', url: 'https://www.infoq.cn', kw: 'infoq 架构 资讯' },
  { name: 'Can I use', url: 'https://caniuse.com', kw: 'caniuse 兼容性 浏览器 支持' },
  { name: 'Chrome 文档', url: 'https://developer.chrome.com/docs/extensions/', kw: 'chrome extensions 扩展 mv3 文档' },
  { name: 'React', url: 'https://react.dev', kw: 'react 前端 框架' },
  { name: 'Vue', url: 'https://cn.vuejs.org', kw: 'vue 前端 框架' },
  { name: 'Flutter', url: 'https://flutter.dev', kw: 'flutter dart 移动 跨端' },
  { name: 'PostgreSQL', url: 'https://www.postgresql.org/docs/', kw: 'pg postgres 数据库 文档' },
  { name: 'Redis', url: 'https://redis.io/docs/', kw: 'redis 缓存 文档' },
  { name: 'Excalidraw', url: 'https://excalidraw.com', kw: '白板 画图 手绘 excalidraw 架构' },
  { name: 'draw.io', url: 'https://app.diagrams.net', kw: 'drawio 流程图 架构图 画图' },
  { name: 'Regex101', url: 'https://regex101.com', kw: '正则 测试 regex101' },
  { name: 'JSON.cn', url: 'https://www.json.cn', kw: 'json 格式化 校验' },
  { name: 'TinyPNG', url: 'https://tinypng.com', kw: '图片 压缩 tinypng png jpg' },
  { name: 'Carbon', url: 'https://carbon.now.sh', kw: '代码 截图 美化 carbon' },

  /* AI */
  { name: '豆包', url: 'https://www.doubao.com', kw: 'doubao 字节 ai 助手' },
  { name: 'ChatGPT', url: 'https://chat.openai.com', kw: 'gpt chatgpt openai ai' },
  { name: 'Claude', url: 'https://claude.ai', kw: 'claude anthropic ai' },
  { name: 'Gemini', url: 'https://gemini.google.com', kw: 'gemini google ai' },
  { name: 'DeepSeek', url: 'https://chat.deepseek.com', kw: 'deepseek 深度求索 ai' },
  { name: 'Kimi', url: 'https://kimi.moonshot.cn', kw: 'kimi 月之暗面 ai 长文本' },
  { name: '通义千问', url: 'https://tongyi.aliyun.com', kw: 'tongyi 通义 阿里 ai qwen' },
  { name: '智谱清言', url: 'https://chatglm.cn', kw: '智谱 chatglm ai' },

  /* 资讯 / 社区 */
  { name: '知乎', url: 'https://www.zhihu.com', kw: 'zhihu 知乎 问答' },
  { name: '微博', url: 'https://weibo.com', kw: 'weibo 微博 热搜' },
  { name: '哔哩哔哩', url: 'https://www.bilibili.com', kw: 'bilibili b站 弹幕 视频' },
  { name: '豆瓣', url: 'https://www.douban.com', kw: 'douban 豆瓣 电影 书' },
  { name: '小红书', url: 'https://www.xiaohongshu.com', kw: 'xhs 小红书 笔记' },
  { name: '虎扑', url: 'https://www.hupu.com', kw: 'hupu 虎扑 体育' },
  { name: '少数派', url: 'https://sspai.com', kw: 'sspai 少数派 效率 工具' },
  { name: '36氪', url: 'https://36kr.com', kw: '36kr 创业 科技 资讯' },

  /* 搜索 / 工具 */
  { name: '百度', url: 'https://www.baidu.com', kw: 'baidu 百度 搜索' },
  { name: 'Google', url: 'https://www.google.com', kw: 'google 谷歌 搜索' },
  { name: '必应', url: 'https://www.bing.com', kw: 'bing 必应 搜索' },
  { name: '百度翻译', url: 'https://fanyi.baidu.com', kw: '翻译 fanyi 百度' },
  { name: 'DeepL', url: 'https://www.deepl.com/translator', kw: 'deepl 翻译' },
  { name: '百度地图', url: 'https://map.baidu.com', kw: 'map 地图 导航 百度' },
  { name: '高德地图', url: 'https://www.amap.com', kw: 'amap 高德 地图 导航' },
  { name: '12306', url: 'https://www.12306.cn', kw: '12306 火车票 高铁 抢票' },
  { name: '阿里云', url: 'https://www.aliyun.com', kw: 'aliyun 阿里云 服务器 云' },
  { name: '腾讯云', url: 'https://cloud.tencent.com', kw: 'tencent 腾讯云 服务器' },
  { name: 'sm.ms 图床', url: 'https://sm.ms', kw: '图床 smms 图片 上传' },
  { name: '夸克网盘', url: 'https://pan.quark.cn', kw: 'quark 夸克 网盘' },

  /* 效率 / 文档 */
  { name: '飞书', url: 'https://www.feishu.cn', kw: 'feishu lark 飞书 文档 协同' },
  { name: '语雀', url: 'https://www.yuque.com', kw: 'yuque 语雀 笔记 文档' },
  { name: 'Notion', url: 'https://www.notion.so', kw: 'notion 笔记 数据库' },
  { name: 'Figma', url: 'https://www.figma.com', kw: 'figma 设计 ui 稿' },
  { name: 'processon', url: 'https://www.processon.com', kw: 'processon 流程图 思维导图' },
  { name: '石墨文档', url: 'https://shimo.im', kw: 'shimo 石墨 文档' },

  /* 娱乐 / 生活 */
  { name: '网易云音乐', url: 'https://music.163.com', kw: 'music 163 网易云 音乐' },
  { name: '腾讯视频', url: 'https://v.qq.com', kw: '腾讯视频 影视' },
  { name: '爱奇艺', url: 'https://www.iqiyi.com', kw: 'iqiyi 爱奇艺 影视' },
  { name: '抖音', url: 'https://www.douyin.com', kw: 'douyin 抖音 短视频' },
  { name: '淘宝', url: 'https://www.taobao.com', kw: 'taobao 淘宝 购物' },
  { name: '京东', url: 'https://www.jd.com', kw: 'jd 京东 购物' },
  { name: '美团', url: 'https://www.meituan.com', kw: 'meituan 美团 外卖' },
  { name: '大众点评', url: 'https://www.dianping.com', kw: 'dianping 点评 餐厅' },
  { name: '携程', url: 'https://www.ctrip.com', kw: 'ctrip 携程 机票 酒店' }
];

/** 模糊匹配：名称 / 关键词 / 域名 */
export function searchSites(keyword, limit = 24) {
  const q = String(keyword || '').trim().toLowerCase();
  if (!q) return SITES.slice(0, limit);
  const scored = [];
  for (const site of SITES) {
    const name = site.name.toLowerCase();
    const hay = name + ' ' + site.kw + ' ' + site.url;
    const idx = hay.indexOf(q);
    if (idx === -1) continue;
    let score = idx;
    if (name.startsWith(q)) score -= 100;
    scored.push({ site, score });
  }
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((x) => x.site);
}
