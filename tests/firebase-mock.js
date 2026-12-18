// Falešný Firebase compat SDK pro testy (gstatic se v testech nenačítá).
// window.__MOCK_USER = { uid } → přihlášený uživatel; data jsou jen v paměti (window.__MOCK_DB).
(function () {
  const db = window.__MOCK_DB = Object.assign({}, window.__MOCK_SEED || {});
  const listeners = [];
  const user = window.__MOCK_USER || null;
  function docRef(path) {
    return {
      id: path.split('/').pop(), path,
      collection: name => colRef(path + '/' + name),
      set(data, opt) { db[path] = opt && opt.merge ? { ...(db[path] || {}), ...data } : data; fire(path); return Promise.resolve(); },
      delete() { delete db[path]; fire(path, true); return Promise.resolve(); },
      get() { return Promise.resolve(snapDoc(path)); },
      onSnapshot(cb) { setTimeout(() => cb(snapDoc(path)), 0); return () => {}; }
    };
  }
  function snapDoc(path) { return { id: path.split('/').pop(), exists: path in db, data: () => db[path] }; }
  function colRef(path) {
    return {
      doc: id => docRef(path + '/' + id),
      onSnapshot(cb) {
        const docs = Object.keys(db).filter(k => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/'));
        setTimeout(() => cb({ metadata: { fromCache: false }, docChanges: () => docs.map(k => ({ type: 'added', doc: snapDoc(k) })) }), 0);
        listeners.push({ path, cb });
        return () => {};
      }
    };
  }
  function fire(path, removed) {
    listeners.filter(l => path.startsWith(l.path + '/')).forEach(l => l.cb({ metadata: { fromCache: false }, docChanges: () => [{ type: removed ? 'removed' : 'modified', doc: snapDoc(path) }] }));
  }
  const auth = {
    onAuthStateChanged(cb) { setTimeout(() => cb(user), 0); return () => {}; },
    signInWithEmailAndPassword: () => Promise.resolve(), signOut: () => Promise.resolve(), sendPasswordResetEmail: () => Promise.resolve()
  };
  const firestore = { collection: name => colRef(name), enablePersistence: () => Promise.resolve() };
  const functions = { httpsCallable: name => () => Promise.reject({ code: 'functions/not-found', message: name }) };
  const app = { functions: () => functions };
  window.firebase = { apps: [], initializeApp() { this.apps.push(app); return app; }, app: () => app, auth: () => auth, firestore: () => firestore, functions: () => functions };
})();
