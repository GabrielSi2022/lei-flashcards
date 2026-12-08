export const MIN_EASE_FACTOR = 1.3;
export const DEFAULT_EASE_FACTOR = 2.5;

export const GRADES = [
  { nota: 1, key: 'errei', label: 'Errei' },
  { nota: 2, key: 'dificil', label: 'Difícil' },
  { nota: 3, key: 'bom', label: 'Bom' },
  { nota: 4, key: 'facil', label: 'Fácil' },
];

function roundEase(value) {
  return Math.round(value * 1000) / 1000;
}

function clampEase(value) {
  return roundEase(Math.max(MIN_EASE_FACTOR, value));
}

function addDaysIso(baseDate, days) {
  const next = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
  return next.toISOString();
}

export function formatIntervalLabel(nota, intervalDays) {
  if (nota === 1 || intervalDays <= 0) return 'Hoje';
  if (intervalDays < 60) return `${intervalDays}d`;
  if (intervalDays < 365) return `${Math.round(intervalDays / 30)}m`;
  return `${(intervalDays / 365).toFixed(1)}a`;
}

export function evaluateCard(card, nota, nowDate = new Date()) {
  const now = nowDate instanceof Date ? nowDate : new Date(nowDate);
  const currentRep = Number(card.repeticoes) || 0;
  const currentInt = Number(card.intervalo_dias) || 0;
  const currentEf = Number(card.fator_facilidade) || DEFAULT_EASE_FACTOR;
  const currentRev = Number(card.total_revisoes) || 0;
  const currentErr = Number(card.total_erros) || 0;

  let nextRep = currentRep;
  let nextInt = currentInt;
  let nextEf = currentEf;
  let nextErr = currentErr;
  let reinsertInSession = false;
  let nextReviewIso;

  switch (nota) {
    case 1: // Errei
      nextRep = 0;
      nextInt = 0;
      nextErr = currentErr + 1;
      nextEf = clampEase(currentEf - 0.20);
      nextReviewIso = addDaysIso(now, 1);
      reinsertInSession = true;
      break;
    case 2: // Difícil
      nextInt = currentRep === 0 ? 1 : Math.max(1, Math.round(currentInt * 1.2));
      nextEf = clampEase(currentEf - 0.15);
      nextReviewIso = addDaysIso(now, nextInt);
      break;
    case 3: // Bom
      if (currentRep === 0) {
        nextInt = 1;
      } else if (currentRep === 1) {
        nextInt = 3;
      } else {
        nextInt = Math.max(1, Math.round(currentInt * currentEf));
      }
      nextRep = currentRep + 1;
      nextReviewIso = addDaysIso(now, nextInt);
      break;
    case 4: // Fácil
      if (currentRep === 0) {
        nextInt = 4;
      } else {
        nextInt = Math.max(1, Math.round(currentInt * currentEf * 1.3));
      }
      nextRep = currentRep + 1;
      nextEf = roundEase(currentEf + 0.15);
      nextReviewIso = addDaysIso(now, nextInt);
      break;
    default:
      throw new Error(`Nota SM-2 inválida: ${nota}`);
  }

  const updatedCard = {
    ...card,
    intervalo_dias: nextInt,
    repeticoes: nextRep,
    fator_facilidade: nextEf,
    proxima_revisao: nextReviewIso,
    total_revisoes: currentRev + 1,
    total_erros: nextErr,
  };

  const historyEntry = {
    card_id: card.id,
    nota,
    data_revisao: now.toISOString(),
  };

  return {
    updatedCard,
    historyEntry,
    reinsertInSession,
    intervalLabel: formatIntervalLabel(nota, nextInt),
  };
}

export function previewIntervals(card, nowDate = new Date()) {
  const result = {};
  for (const g of GRADES) {
    result[g.nota] = evaluateCard(card, g.nota, nowDate).intervalLabel;
  }
  return result;
}

export function topicKey(materia, assunto) {
  return `${materia}\u0000${assunto}`;
}

export function computeTopicErrorRate(totalErros, totalRevisoes) {
  return totalErros / Math.max(1, totalRevisoes);
}

/**
 * Ordena cards vencidos pela fila inteligente de pontos fracos:
 * 1. Maior taxa_erro_assunto (DESC)
 * 2. Menor fator_facilidade (ASC)
 * 3. proxima_revisao mais antiga (ASC)
 */
export function sortSmartQueue(cards, topicErrorRates) {
  return [...cards].sort((a, b) => {
    const rateA = topicErrorRates.get(topicKey(a.materia, a.assunto)) ?? 0;
    const rateB = topicErrorRates.get(topicKey(b.materia, b.assunto)) ?? 0;
    if (rateB !== rateA) return rateB - rateA;

    const efA = Number(a.fator_facilidade) || DEFAULT_EASE_FACTOR;
    const efB = Number(b.fator_facilidade) || DEFAULT_EASE_FACTOR;
    if (efA !== efB) return efA - efB;

    const revCmp = String(a.proxima_revisao).localeCompare(String(b.proxima_revisao));
    if (revCmp !== 0) return revCmp;

    return (a.id ?? 0) - (b.id ?? 0);
  });
}
