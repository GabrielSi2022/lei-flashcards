import { DEFAULT_EASE_FACTOR, MIN_EASE_FACTOR } from './sm2.js';

export const BACKUP_FORMAT_VERSION = 1;

export class JsonImportError extends Error {
  constructor(message) {
    super(message);
    this.name = 'JsonImportError';
  }
}

function decodeJson(raw) {
  const trimmed = String(raw ?? '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    throw new JsonImportError(
      'O conteúdo JSON está vazio. Cole um JSON válido antes de importar.'
    );
  }
  try {
    return JSON.parse(trimmed);
  } catch (err) {
    throw new JsonImportError(
      `Erro de sintaxe no JSON: verifique aspas duplas, vírgulas extras e colchetes/chaves.\nDetalhe: ${err.message}`
    );
  }
}

function requireString(obj, key, itemIndex) {
  const value = obj[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new JsonImportError(
      `Item #${itemIndex}: campo obrigatório "${key}" ausente ou vazio.`
    );
  }
  return value.trim();
}

function normalizeCardType(raw, itemIndex) {
  const norm = raw.trim().toLowerCase();
  if (norm === 'cloze' || norm === 'qa') return norm;
  throw new JsonImportError(
    `Item #${itemIndex}: tipo inválido "${raw}". Use "cloze" ou "qa".`
  );
}

function optionalIsoDate(value, fallbackIso) {
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return fallbackIso;
}

export function parseCardsForImport(rawJson, nowDate = new Date()) {
  const decoded = decodeJson(rawJson);
  let items;

  if (Array.isArray(decoded)) {
    items = decoded;
  } else if (decoded && typeof decoded === 'object' && Array.isArray(decoded.cards)) {
    items = decoded.cards;
  } else {
    throw new JsonImportError(
      'Estrutura inválida: o JSON deve ser uma lista de objetos ([ ... ]) ou um objeto contendo a chave "cards".'
    );
  }

  if (items.length === 0) {
    throw new JsonImportError(
      'A lista de cards está vazia. Adicione ao menos um card para importar.'
    );
  }

  const nowIso = nowDate.toISOString();
  const cards = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const indexLabel = i + 1;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new JsonImportError(
        `Item #${indexLabel} inválido: esperado um objeto JSON com os campos do card.`
      );
    }

    const materia = requireString(item, 'materia', indexLabel);
    const assunto = requireString(item, 'assunto', indexLabel);
    const tipoRaw = requireString(item, 'tipo', indexLabel);
    const tipo = normalizeCardType(tipoRaw, indexLabel);
    const frente = requireString(item, 'frente', indexLabel);
    const verso = requireString(item, 'verso', indexLabel);

    if (item.artigo !== undefined && item.artigo !== null && typeof item.artigo !== 'string') {
      throw new JsonImportError(
        `Item #${indexLabel}: o campo "artigo" deve ser texto ou nulo.`
      );
    }
    const artigo = typeof item.artigo === 'string' && item.artigo.trim()
      ? item.artigo.trim()
      : null;

    cards.push({
      materia,
      assunto,
      tipo,
      frente,
      verso,
      artigo,
      intervalo_dias: 0,
      repeticoes: 0,
      fator_facilidade: DEFAULT_EASE_FACTOR,
      proxima_revisao: nowIso,
      total_revisoes: 0,
      total_erros: 0,
      criado_em: nowIso,
    });
  }

  return cards;
}

export function parseBackupJson(rawJson, nowDate = new Date()) {
  const decoded = decodeJson(rawJson);
  const nowIso = nowDate.toISOString();

  let rawCards;
  let rawHistory = [];
  let exportedAt = null;

  if (Array.isArray(decoded)) {
    rawCards = decoded;
  } else if (decoded && typeof decoded === 'object' && Array.isArray(decoded.cards)) {
    rawCards = decoded.cards;
    if (Array.isArray(decoded.historico_revisoes)) {
      rawHistory = decoded.historico_revisoes;
    }
    if (typeof decoded.exported_at === 'string') {
      const dt = new Date(decoded.exported_at);
      if (!Number.isNaN(dt.getTime())) exportedAt = dt.toISOString();
    }
  } else {
    throw new JsonImportError(
      'Backup inválido: esperado um arquivo de backup com chave "cards" ou uma lista de cards.'
    );
  }

  const cards = [];
  for (let i = 0; i < rawCards.length; i++) {
    const item = rawCards[i];
    const indexLabel = i + 1;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new JsonImportError(`Backup inválido no card #${indexLabel}.`);
    }

    const materia = requireString(item, 'materia', indexLabel);
    const assunto = requireString(item, 'assunto', indexLabel);
    const tipo = normalizeCardType(requireString(item, 'tipo', indexLabel), indexLabel);
    const frente = requireString(item, 'frente', indexLabel);
    const verso = requireString(item, 'verso', indexLabel);
    const artigo = typeof item.artigo === 'string' && item.artigo.trim()
      ? item.artigo.trim()
      : null;

    const intervaloDias = Number.isFinite(Number(item.intervalo_dias))
      ? Math.max(0, Math.trunc(Number(item.intervalo_dias)))
      : 0;
    const repeticoes = Number.isFinite(Number(item.repeticoes))
      ? Math.max(0, Math.trunc(Number(item.repeticoes)))
      : 0;
    const fatorFacilidade = Number.isFinite(Number(item.fator_facilidade))
      ? Math.max(MIN_EASE_FACTOR, Number(item.fator_facilidade))
      : DEFAULT_EASE_FACTOR;
    const totalRevisoes = Number.isFinite(Number(item.total_revisoes))
      ? Math.max(0, Math.trunc(Number(item.total_revisoes)))
      : 0;
    const totalErros = Number.isFinite(Number(item.total_erros))
      ? Math.max(0, Math.trunc(Number(item.total_erros)))
      : 0;

    const card = {
      materia,
      assunto,
      tipo,
      frente,
      verso,
      artigo,
      intervalo_dias: intervaloDias,
      repeticoes,
      fator_facilidade: fatorFacilidade,
      proxima_revisao: optionalIsoDate(item.proxima_revisao, nowIso),
      total_revisoes: totalRevisoes,
      total_erros: totalErros,
      criado_em: optionalIsoDate(item.criado_em, nowIso),
    };

    if (Number.isInteger(item.id) && item.id > 0) {
      card.id = item.id;
    }

    cards.push(card);
  }

  const history = [];
  for (const entry of rawHistory) {
    if (!entry || typeof entry !== 'object') continue;
    const cardId = Number(entry.card_id);
    const nota = Number(entry.nota);
    const dt = typeof entry.data_revisao === 'string' ? new Date(entry.data_revisao) : null;
    if (
      !Number.isInteger(cardId) ||
      !Number.isInteger(nota) ||
      nota < 1 ||
      nota > 4 ||
      !dt ||
      Number.isNaN(dt.getTime())
    ) {
      continue;
    }
    history.push({
      card_id: cardId,
      nota,
      data_revisao: dt.toISOString(),
    });
  }

  return { cards, history, exportedAt };
}

/**
 * Gera backup JSON 100% compatível com o aplicativo Flutter Android (lei_flashcards.db).
 */
export function buildBackupJson(cards, history, exportedAt = new Date()) {
  const payload = {
    app: 'lei_flashcards',
    version: BACKUP_FORMAT_VERSION,
    exported_at: exportedAt.toISOString(),
    total_cards: cards.length,
    cards: cards.map((c) => ({
      id: c.id ?? null,
      materia: c.materia,
      assunto: c.assunto,
      tipo: c.tipo,
      frente: c.frente,
      verso: c.verso,
      artigo: c.artigo ?? null,
      intervalo_dias: c.intervalo_dias ?? 0,
      repeticoes: c.repeticoes ?? 0,
      fator_facilidade: c.fator_facilidade ?? DEFAULT_EASE_FACTOR,
      proxima_revisao: c.proxima_revisao,
      total_revisoes: c.total_revisoes ?? 0,
      total_erros: c.total_erros ?? 0,
      criado_em: c.criado_em,
    })),
    historico_revisoes: history.map((h) => ({
      id: h.id ?? null,
      card_id: h.card_id,
      nota: h.nota,
      data_revisao: h.data_revisao,
    })),
  };

  return JSON.stringify(payload, null, 2);
}

export const SAMPLE_IMPORT_JSON = JSON.stringify(
  [
    {
      materia: 'Direito Penal',
      assunto: 'Aplicação da Lei Penal',
      tipo: 'cloze',
      frente:
        'A lei posterior, que de qualquer modo favorecer o agente, {{aplica-se aos fatos anteriores}}, ainda que decididos por sentença condenatória transitada em julgado.',
      verso:
        'Retroatividade da lei penal mais benéfica (novatio legis in mellius). Atenção: alcança inclusive fatos já cobertos pela coisa julgada.',
      artigo: 'Art. 2º, parágrafo único, CP',
    },
    {
      materia: 'Direito Processual Penal',
      assunto: 'Inquérito Policial - Prazos',
      tipo: 'cloze',
      frente:
        'O inquérito deverá terminar no prazo de {{10 dias}}, se o indiciado tiver sido preso em flagrante, ou estiver preso preventivamente, ou no prazo de {{30 dias}}, quando estiver solto.',
      verso:
        'Regra geral do CPP. Cuidado com leis especiais: na Lei de Drogas o prazo é de 30 dias (preso) e 90 dias (solto), duplicáveis.',
      artigo: 'Art. 10, caput, CPP',
    },
    {
      materia: 'Direito Processual Penal',
      assunto: 'Inquérito Policial - Características',
      tipo: 'qa',
      frente:
        'A autoridade policial pode mandar arquivar os autos de inquérito policial?',
      verso:
        'Não. A autoridade policial NÃO poderá mandar arquivar autos de inquérito (princípio da indisponibilidade do IP).',
      artigo: 'Art. 17, CPP',
    },
    {
      materia: 'Direito Constitucional',
      assunto: 'Direitos e Garantias Fundamentais',
      tipo: 'cloze',
      frente:
        'A casa é asilo inviolável do indivíduo, ninguém nela podendo penetrar sem consentimento do morador, salvo em caso de {{flagrante delito}} ou {{desastre}}, ou para {{prestar socorro}}, ou, durante o dia, por {{determinação judicial}}.',
      verso:
        'Pegadinha clássica: determinação judicial só permite ingresso DURANTE O DIA. Flagrante, desastre e socorro autorizam a qualquer hora (dia ou noite).',
      artigo: 'Art. 5º, XI, CF/88',
    },
    {
      materia: 'Direito Administrativo',
      assunto: 'Princípios da Administração Pública',
      tipo: 'qa',
      frente:
        'Quais são os 5 princípios expressos no caput do art. 37 da Constituição Federal?',
      verso:
        'Legalidade, Impessoalidade, Moralidade, Publicidade e Eficiência (LIMPE). Lembre-se: a Eficiência foi inserida pela EC nº 19/1998.',
      artigo: 'Art. 37, caput, CF/88',
    },
    {
      materia: 'Direito Penal',
      assunto: 'Crime Tentado e Consumado',
      tipo: 'cloze',
      frente:
        'Salvo disposição em contrário, pune-se a tentativa com a pena correspondente ao crime consumado, diminuída de {{um a dois terços}}.',
      verso:
        'Teoria objetiva (realística) adotada como regra pelo Código Penal. A fração de redução varia conforme o iter criminis percorrido.',
      artigo: 'Art. 14, parágrafo único, CP',
    },
  ],
  null,
  2
);
