/** Artwork keyword tables shared by the business adapter and the DOM runtime. */
export const ARTWORK_PATTERNS = {
  subject: [
    [/语文|chinese/i, 'chinese'],
    [/英语|english/i, 'english'],
    [/数学|math/i, 'math'],
    [/道法|道德|法治|ethics/i, 'ethics'],
    [/体育|sport|pe_health/i, 'sports'],
    [/美术|艺术|art/i, 'art'],
    [/社会|历史|地理|social/i, 'social'],
    [/科技|科学|信息|science/i, 'science'],
  ],
  topic: [
    // 百分 is tested before 分数: the real name "百分数" contains the substring "分数".
    [/百分|percent/i, 'percent'],
    [/分数|fraction/i, 'fraction'],
    [/小数|decimal/i, 'decimal'],
    [/比例|比与比|ratio|proportion/i, 'ratio'],
    [/概率|统计|probability/i, 'probability'],
    [/测量|单位|measurement/i, 'measurement'],
    [/几何|形状|空间|变换|geometry/i, 'geometry'],
    // Real topic names write the operation out ("乘法和除法", "加法和减法").
    [/整数|加减|乘除|加法|减法|乘法|除法|位值|数与代数|数的表示|运算|integer|arithmetic/i, 'integer'],
    [/阅读|古诗|识字|写作|reading/i, 'reading'],
    [/词汇|语法|口语|vocabulary|grammar/i, 'language'],
    [/实验|物理|化学|experiment/i, 'experiment'],
    [/音乐|节奏|music/i, 'music'],
    [/地图|地理|map/i, 'map'],
  ],
}

export function artworkKeyFromLabel(kind, text) {
  return ARTWORK_PATTERNS[kind].find(([pattern]) => pattern.test(text ?? ''))?.[1]
}
