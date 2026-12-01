const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

export function countBillableCharacters(text) {
  let count = 0;
  for (const character of text) count += /\p{Script=Han}/u.test(character) ? 2 : 1;
  return count;
}

export function createUsageTracker() {
  let provider;
  let requests = 0;
  let completed = 0;
  let missingTokens = 0;
  const totals = new Map();

  return {
    start(name) {
      provider = name;
      requests++;
    },
    complete(metrics, { tokenUsageMissing = false } = {}) {
      completed++;
      if (tokenUsageMissing) missingTokens++;
      for (const [label, value] of Object.entries(metrics)) {
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
          totals.set(label, (totals.get(label) ?? 0) + value);
        }
      }
    },
    summary() {
      if (!requests) return '';
      const parts = [`${provider}在线用量 请求 ${number.format(requests)} 次（合成成功 ${number.format(completed)} 次）`];
      for (const [label, total] of totals) parts.push(`${label} ${number.format(total)}`);
      if (missingTokens) parts.push(`${number.format(missingTokens)} 次未返回完整 Token 用量`);
      return parts.join(' · ');
    },
    suffix() {
      const summary = this.summary();
      return summary ? ` · ${summary}` : '';
    },
  };
}
