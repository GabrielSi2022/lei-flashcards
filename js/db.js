import {
  DEFAULT_EASE_FACTOR,
  computeTopicErrorRate,
  sortSmartQueue,
  topicKey,
} from './sm2.js';

const DB_NAME = 'lei_flashcards_db';
const DB_VERSION = 1;
const STORE_CARDS = 'cards';
const STORE_HISTORY = 'historico_revisoes';

let dbPromise = null;

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

export async function openDatabase() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(STORE_CARDS)) {
        const cardStore = db.createObjectStore(STORE_CARDS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        cardStore.createIndex('materia', 'materia', { unique: false });
        cardStore.createIndex('materia_assunto', ['materia', 'assunto'], { unique: false });
        cardStore.createIndex('proxima_revisao', 'proxima_revisao', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_HISTORY)) {
        const histStore = db.createObjectStore(STORE_HISTORY, {
          keyPath: 'id',
          autoIncrement: true,
        });
        histStore.createIndex('card_id', 'card_id', { unique: false });
        histStore.createIndex('data_revisao', 'data_revisao', { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  // Solicita persistência de armazenamento (melhor suporte em Android/Desktop)
  if (navigator.storage && typeof navigator.storage.persist === 'function') {
    navigator.storage.persist().catch(() => {});
  }

  return dbPromise;
}

export async function getAllCards() {
  const db = await openDatabase();
  const tx = db.transaction(STORE_CARDS, 'readonly');
  const cards = await requestToPromise(tx.objectStore(STORE_CARDS).getAll());
  return cards.sort((a, b) => {
    const m = a.materia.localeCompare(b.materia, 'pt-BR');
    if (m !== 0) return m;
    const s = a.assunto.localeCompare(b.assunto, 'pt-BR');
    if (s !== 0) return s;
    return (a.id ?? 0) - (b.id ?? 0);
  });
}

export async function getAllHistory() {
  const db = await openDatabase();
  const tx = db.transaction(STORE_HISTORY, 'readonly');
  const rows = await requestToPromise(tx.objectStore(STORE_HISTORY).getAll());
  return rows.sort((a, b) =>
    String(a.data_revisao).localeCompare(String(b.data_revisao))
  );
}

export async function insertCard(cardData) {
  const db = await openDatabase();
  const nowIso = new Date().toISOString();
  const record = {
    materia: cardData.materia.trim(),
    assunto: cardData.assunto.trim(),
    tipo: cardData.tipo,
    frente: cardData.frente.trim(),
    verso: cardData.verso.trim(),
    artigo: cardData.artigo && cardData.artigo.trim() ? cardData.artigo.trim() : null,
    intervalo_dias: cardData.intervalo_dias ?? 0,
    repeticoes: cardData.repeticoes ?? 0,
    fator_facilidade: cardData.fator_facilidade ?? DEFAULT_EASE_FACTOR,
    proxima_revisao: cardData.proxima_revisao ?? nowIso,
    total_revisoes: cardData.total_revisoes ?? 0,
    total_erros: cardData.total_erros ?? 0,
    criado_em: cardData.criado_em ?? nowIso,
  };

  const tx = db.transaction(STORE_CARDS, 'readwrite');
  const id = await requestToPromise(tx.objectStore(STORE_CARDS).add(record));
  await transactionDone(tx);
  return { ...record, id };
}

export async function insertCardsBatch(cards) {
  if (!cards.length) return 0;
  const db = await openDatabase();
  const tx = db.transaction(STORE_CARDS, 'readwrite');
  const store = tx.objectStore(STORE_CARDS);

  for (const c of cards) {
    const copy = { ...c };
    delete copy.id;
    store.add(copy);
  }

  await transactionDone(tx);
  return cards.length;
}

export async function updateCard(card) {
  if (!card.id) throw new Error('Card precisa de id para atualização.');
  const db = await openDatabase();
  const tx = db.transaction(STORE_CARDS, 'readwrite');
  tx.objectStore(STORE_CARDS).put(card);
  await transactionDone(tx);
  return card;
}

export async function deleteCard(cardId) {
  const db = await openDatabase();
  const tx = db.transaction([STORE_CARDS, STORE_HISTORY], 'readwrite');
  tx.objectStore(STORE_CARDS).delete(cardId);

  const histStore = tx.objectStore(STORE_HISTORY);
  const idx = histStore.index('card_id');
  const histKeys = await requestToPromise(idx.getAllKeys(cardId));
  for (const key of histKeys) {
    histStore.delete(key);
  }

  await transactionDone(tx);
}

export async function recordReviewAndUpdateCard(updatedCard, historyEntry) {
  const db = await openDatabase();
  const tx = db.transaction([STORE_CARDS, STORE_HISTORY], 'readwrite');
  tx.objectStore(STORE_CARDS).put(updatedCard);
  tx.objectStore(STORE_HISTORY).add(historyEntry);
  await transactionDone(tx);
}

export async function resetCardProgress(cardId, { resetSm2 = true } = {}) {
  const db = await openDatabase();
  const tx = db.transaction([STORE_CARDS, STORE_HISTORY], 'readwrite');
  const cardStore = tx.objectStore(STORE_CARDS);
  const histStore = tx.objectStore(STORE_HISTORY);

  const card = await requestToPromise(cardStore.get(cardId));
  if (!card) return null;

  const updated = {
    ...card,
    total_revisoes: 0,
    total_erros: 0,
    ...(resetSm2
      ? {
          intervalo_dias: 0,
          repeticoes: 0,
          fator_facilidade: DEFAULT_EASE_FACTOR,
          proxima_revisao: new Date().toISOString(),
        }
      : {}),
  };

  cardStore.put(updated);

  const histKeys = await requestToPromise(histStore.index('card_id').getAllKeys(cardId));
  for (const key of histKeys) {
    histStore.delete(key);
  }

  await transactionDone(tx);
  return updated;
}

/**
 * Reseta porcentagens de acerto/erro (e opcionalmente agenda SM-2):
 * - scope: 'all' | 'materia' | 'assunto'
 * - resetSm2: false (zera apenas porcentagens/erros/revisões/histórico)
 *             true  (zera porcentagens + reinicia intervalo, repetições, EF e próxima revisão)
 */
export async function resetAccuracyStats({
  scope = 'all',
  materia = null,
  assunto = null,
  resetSm2 = false,
}) {
  const db = await openDatabase();
  const tx = db.transaction([STORE_CARDS, STORE_HISTORY], 'readwrite');
  const cardStore = tx.objectStore(STORE_CARDS);
  const histStore = tx.objectStore(STORE_HISTORY);

  const allCards = await requestToPromise(cardStore.getAll());
  const nowIso = new Date().toISOString();
  const targetIds = new Set();

  for (const card of allCards) {
    const matches =
      scope === 'all' ||
      (scope === 'materia' && card.materia === materia) ||
      (scope === 'assunto' && card.materia === materia && card.assunto === assunto);

    if (!matches) continue;

    targetIds.add(card.id);
    const updated = {
      ...card,
      total_revisoes: 0,
      total_erros: 0,
      ...(resetSm2
        ? {
            intervalo_dias: 0,
            repeticoes: 0,
            fator_facilidade: DEFAULT_EASE_FACTOR,
            proxima_revisao: nowIso,
          }
        : {}),
    };
    cardStore.put(updated);
  }

  let deletedHistory = 0;
  if (scope === 'all') {
    const allHistKeys = await requestToPromise(histStore.getAllKeys());
    deletedHistory = allHistKeys.length;
    histStore.clear();
  } else if (targetIds.size > 0) {
    const idx = histStore.index('card_id');
    for (const id of targetIds) {
      const keys = await requestToPromise(idx.getAllKeys(id));
      for (const k of keys) {
        histStore.delete(k);
        deletedHistory++;
      }
    }
  }

  await transactionDone(tx);
  return {
    affectedCards: targetIds.size,
    deletedHistory,
  };
}

export async function restoreBackup({ cards, history, replaceExisting }) {
  const db = await openDatabase();
  const tx = db.transaction([STORE_CARDS, STORE_HISTORY], 'readwrite');
  const cardStore = tx.objectStore(STORE_CARDS);
  const histStore = tx.objectStore(STORE_HISTORY);

  if (replaceExisting) {
    histStore.clear();
    cardStore.clear();
  }

  const idMap = new Map();
  let restoredCount = 0;

  for (const card of cards) {
    const oldId = card.id;
    const toInsert = { ...card };
    if (!replaceExisting || !Number.isInteger(oldId) || oldId <= 0) {
      delete toInsert.id;
    }
    const newId = await requestToPromise(cardStore.add(toInsert));
    restoredCount++;
    if (Number.isInteger(oldId) && oldId > 0) {
      idMap.set(oldId, newId);
    }
  }

  for (const entry of history) {
    const mappedId = idMap.get(entry.card_id);
    if (!mappedId) continue;
    histStore.add({
      card_id: mappedId,
      nota: entry.nota,
      data_revisao: entry.data_revisao,
    });
  }

  await transactionDone(tx);
  return restoredCount;
}

// ============================================================
// Consultas analíticas e filas em memória (rápidas e puras)
// ============================================================

export function getDistinctMaterias(cards) {
  return [...new Set(cards.map((c) => c.materia))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR')
  );
}

export function getTopicStats(cards, materiaFilter = null, nowDate = new Date()) {
  const nowIso = nowDate.toISOString();
  const map = new Map();

  for (const c of cards) {
    if (materiaFilter && c.materia !== materiaFilter) continue;
    const key = topicKey(c.materia, c.assunto);
    if (!map.has(key)) {
      map.set(key, {
        materia: c.materia,
        assunto: c.assunto,
        totalCards: 0,
        dueCards: 0,
        totalRevisoes: 0,
        totalErros: 0,
      });
    }
    const stat = map.get(key);
    stat.totalCards += 1;
    if (String(c.proxima_revisao) <= nowIso) stat.dueCards += 1;
    stat.totalRevisoes += Number(c.total_revisoes) || 0;
    stat.totalErros += Number(c.total_erros) || 0;
  }

  return [...map.values()]
    .map((stat) => {
      const taxaErro = computeTopicErrorRate(stat.totalErros, stat.totalRevisoes);
      const percentualErro = taxaErro * 100;
      const hasReviews = stat.totalRevisoes > 0;
      const percentualAcerto = hasReviews ? Math.max(0, 100 - percentualErro) : 0;
      return {
        ...stat,
        taxaErro,
        percentualErro,
        percentualAcerto,
        hasReviews,
      };
    })
    .sort((a, b) => {
      const m = a.materia.localeCompare(b.materia, 'pt-BR');
      if (m !== 0) return m;
      return a.assunto.localeCompare(b.assunto, 'pt-BR');
    });
}

export function getSubjectGroups(cards, nowDate = new Date()) {
  const topics = getTopicStats(cards, null, nowDate);
  const grouped = new Map();

  for (const t of topics) {
    if (!grouped.has(t.materia)) {
      grouped.set(t.materia, {
        materia: t.materia,
        topics: [],
        totalCards: 0,
        dueCards: 0,
        totalRevisoes: 0,
        totalErros: 0,
      });
    }
    const g = grouped.get(t.materia);
    g.topics.push(t);
    g.totalCards += t.totalCards;
    g.dueCards += t.dueCards;
    g.totalRevisoes += t.totalRevisoes;
    g.totalErros += t.totalErros;
  }

  return [...grouped.values()].map((g) => {
    const taxaErro = computeTopicErrorRate(g.totalErros, g.totalRevisoes);
    const percentualErro = taxaErro * 100;
    const hasReviews = g.totalRevisoes > 0;
    return {
      ...g,
      taxaErro,
      percentualErro,
      percentualAcerto: hasReviews ? Math.max(0, 100 - percentualErro) : 0,
      hasReviews,
    };
  });
}

export function getTopWeakTopics(cards, materiaFilter = null, limit = 3) {
  return getTopicStats(cards, materiaFilter)
    .filter((t) => t.totalErros > 0)
    .sort((a, b) => {
      if (b.taxaErro !== a.taxaErro) return b.taxaErro - a.taxaErro;
      if (b.totalErros !== a.totalErros) return b.totalErros - a.totalErros;
      return a.assunto.localeCompare(b.assunto, 'pt-BR');
    })
    .slice(0, limit);
}

export function getSmartStudyQueue(cards, materiaFilter = null, nowDate = new Date()) {
  const nowIso = nowDate.toISOString();
  const topicStats = getTopicStats(cards, null, nowDate);
  const errorMap = new Map(
    topicStats.map((t) => [topicKey(t.materia, t.assunto), t.taxaErro])
  );

  const due = cards.filter((c) => {
    if (materiaFilter && c.materia !== materiaFilter) return false;
    return String(c.proxima_revisao) <= nowIso;
  });

  return sortSmartQueue(due, errorMap);
}

export function getWeakPointsQueue(cards, materiaFilter = null) {
  const topicStats = getTopicStats(cards, null);
  const errorMap = new Map(
    topicStats.map((t) => [topicKey(t.materia, t.assunto), t.taxaErro])
  );

  return cards
    .filter((c) => {
      if (materiaFilter && c.materia !== materiaFilter) return false;
      const topicErr = errorMap.get(topicKey(c.materia, c.assunto)) ?? 0;
      return (Number(c.total_erros) || 0) >= 2 || topicErr > 0.30;
    })
    .sort((a, b) => {
      const errCmp = (Number(b.total_erros) || 0) - (Number(a.total_erros) || 0);
      if (errCmp !== 0) return errCmp;
      const rA = errorMap.get(topicKey(a.materia, a.assunto)) ?? 0;
      const rB = errorMap.get(topicKey(b.materia, b.assunto)) ?? 0;
      if (rB !== rA) return rB - rA;
      const efCmp = (Number(a.fator_facilidade) || 2.5) - (Number(b.fator_facilidade) || 2.5);
      if (efCmp !== 0) return efCmp;
      return String(a.proxima_revisao).localeCompare(String(b.proxima_revisao));
    });
}

export function searchCards(cards, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  return cards.filter((c) => {
    return (
      c.frente.toLowerCase().includes(q) ||
      c.verso.toLowerCase().includes(q) ||
      (c.artigo && c.artigo.toLowerCase().includes(q)) ||
      c.assunto.toLowerCase().includes(q) ||
      c.materia.toLowerCase().includes(q)
    );
  });
}

export function getReviewedTodayCount(history, nowDate = new Date()) {
  const startOfDay = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate()
  ).toISOString();
  return history.filter((h) => String(h.data_revisao) >= startOfDay).length;
}
