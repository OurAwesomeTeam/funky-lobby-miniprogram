// pickle 步骤 dataTable 的轻量包装(对齐 cucumber-js DataTable 的常用面)。
class DataTable {
  constructor(pickleTable) {
    this._rows = (pickleTable.rows || []).map((row) => (row.cells || []).map((c) => c.value));
  }

  // 全部行(含表头)
  raw() {
    return this._rows.map((r) => r.slice());
  }

  // 去掉首行(表头)的数据行
  rows() {
    return this._rows.slice(1).map((r) => r.slice());
  }

  // 首行作键:[{列名: 值}, ...]
  hashes() {
    const [header, ...body] = this._rows;
    return body.map((row) => Object.fromEntries((header || []).map((h, i) => [h, row[i]])));
  }

  // 两列表 → {第一列: 第二列}
  rowsHash() {
    for (const row of this._rows) {
      if (row.length !== 2) {
        throw new Error(`rowsHash() 需要两列表，实际有 ${row.length} 列：${JSON.stringify(row)}`);
      }
    }
    return Object.fromEntries(this._rows.map((r) => [r[0], r[1]]));
  }
}

module.exports = { DataTable };
