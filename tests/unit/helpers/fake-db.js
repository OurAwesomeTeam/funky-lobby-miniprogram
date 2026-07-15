// 内存假数据库 adapter — 经 cloudfunctions/api/lib-db.js 的 setDatabase()/setCloud()
// 注入,是数据访问 seam 上的测试侧 adapter(生产侧是 wx-server-sdk)。
// 只实现 api 云函数实际用到的查询面:
//   collection().where().limit/skip/orderBy → get/count
//   collection().add / .doc().get/update/set/remove
//   serverDate / runTransaction(直通执行,无原子性与回滚) / command 操作符
// 与真实 sdk 的已知差异:doc().get() 对不存在的文档 resolve { data: null } 而非
// reject —— 仓库内所有调用方都以 `.catch(() => null)` + 判空处理,两种形状均兼容。
// 另模拟了 CloudBase update 的一处合并语义:普通嵌套对象值会被展开成点路径写入,
// 若目标字段现有值恰好是 null,真实 sdk 会报错(不能在 null 上创建子字段)——
// applyPatch 对这种情况同样抛错,逼迫调用方改用 _.set() 做整体替换。
const OPS = ['eq', 'neq', 'in', 'nin', 'gt', 'gte', 'lt', 'lte', 'exists', 'inc', 'set'];

function createFakeDb(seed) {
  const store = {};
  Object.keys(seed || {}).forEach((name) => {
    store[name] = (seed[name] || []).map((doc, i) => (
      Object.assign({ _id: doc._id || (name + '_' + i) }, doc)
    ));
  });
  let autoId = 0;

  const command = {};
  OPS.forEach((op) => {
    command[op] = (value) => ({ __op: op, value });
  });

  function matchValue(actual, expected) {
    if (expected && typeof expected === 'object' && expected.__op) {
      switch (expected.__op) {
        case 'eq': return actual === expected.value;
        case 'neq': return actual !== expected.value;
        case 'in': return (expected.value || []).indexOf(actual) > -1;
        case 'nin': return (expected.value || []).indexOf(actual) === -1;
        case 'gt': return actual > expected.value;
        case 'gte': return actual >= expected.value;
        case 'lt': return actual < expected.value;
        case 'lte': return actual <= expected.value;
        case 'exists': return expected.value ? actual !== undefined : actual === undefined;
        default: throw new Error('fake-db: 未实现的查询操作符 ' + expected.__op);
      }
    }
    return actual === expected;
  }

  function matches(doc, query) {
    return Object.keys(query || {}).every((key) => matchValue(doc[key], query[key]));
  }

  function applyPatch(doc, data) {
    Object.keys(data || {}).forEach((key) => {
      const value = data[key];
      if (value && typeof value === 'object' && value.__op === 'inc') {
        doc[key] = (doc[key] || 0) + value.value;
      } else if (value && typeof value === 'object' && value.__op === 'set') {
        doc[key] = value.value;
      } else if (value && typeof value === 'object' && !value.__op && doc[key] === null) {
        throw new Error(
          "fake-db: Cannot create field in element {" + key + ": null} — " +
          'CloudBase update 会把嵌套对象展开成点路径,写在 null 上会失败,请用 _.set 整体替换'
        );
      } else {
        doc[key] = value;
      }
    });
  }

  function clone(doc) {
    return JSON.parse(JSON.stringify(doc, (k, v) => (v instanceof Date ? v.toISOString() : v)));
  }

  function collection(name) {
    if (!store[name]) store[name] = [];
    const rows = () => store[name];

    function select(state) {
      let out = rows().filter((doc) => matches(doc, state.query));
      if (state.order) {
        const { field, dir } = state.order;
        out = out.slice().sort((a, b) => {
          const x = a[field], y = b[field];
          const cmp = x < y ? -1 : (x > y ? 1 : 0);
          return dir === 'desc' ? -cmp : cmp;
        });
      }
      const start = state.skip || 0;
      const end = state.limit == null ? out.length : start + state.limit;
      return out.slice(start, end);
    }

    function builder(state) {
      return {
        where: (query) => builder(Object.assign({}, state, { query })),
        skip: (n) => builder(Object.assign({}, state, { skip: n })),
        limit: (n) => builder(Object.assign({}, state, { limit: n })),
        orderBy: (field, dir) => builder(Object.assign({}, state, { order: { field, dir } })),
        get: async () => ({ data: select(state).map(clone) }),
        count: async () => ({ total: select(state).length }),
      };
    }

    return Object.assign(builder({ query: null, skip: 0, limit: null, order: null }), {
      add: async ({ data }) => {
        const doc = Object.assign({ _id: data._id || ('fake_' + (autoId += 1)) }, data);
        rows().push(doc);
        return { _id: doc._id };
      },
      doc: (id) => ({
        get: async () => {
          const found = rows().find((d) => d._id === id);
          return { data: found ? clone(found) : null };
        },
        update: async ({ data }) => {
          const found = rows().find((d) => d._id === id);
          if (!found) throw new Error('fake-db: document_not_found ' + name + '/' + id);
          applyPatch(found, data);
          return { stats: { updated: 1 } };
        },
        set: async ({ data }) => {
          const found = rows().find((d) => d._id === id);
          if (found) {
            store[name] = rows().filter((d) => d._id !== id);
          }
          store[name].push(Object.assign({ _id: id }, data));
          return { stats: { updated: 1 } };
        },
        remove: async () => {
          const before = rows().length;
          store[name] = rows().filter((d) => d._id !== id);
          return { stats: { removed: before - store[name].length } };
        },
      }),
    });
  }

  return {
    collection,
    command,
    serverDate: () => new Date(),
    // 直通事务:按真实顺序执行回调里的操作,但无原子性、无回滚——只供单测。
    runTransaction: async (fn) => fn({ collection }),
    // 测试断言用:直接读内存表。
    __store: store,
  };
}

// cloud API 的测试侧 adapter。默认 getTempFileURL 原样回传 fileID(等价于
// "无需换 URL"),用 overrides 注入记录型实现。
function createFakeCloud(overrides) {
  return Object.assign({
    getWXContext: () => ({ OPENID: 'fake-openid' }),
    getTempFileURL: async ({ fileList }) => ({
      fileList: (fileList || []).map((f) => ({ fileID: f.fileID, tempFileURL: f.fileID, status: 0 })),
    }),
  }, overrides || {});
}

module.exports = { createFakeDb, createFakeCloud };
