/**
 * APP de registro de Contas — backend no Google Sheets
 * Login com Google + uma aba por pessoa.
 *
 * Passo a passo completo no README.md. Resumo:
 *  1. Preencha CLIENT_ID e USUARIOS abaixo.
 *  2. Configurações do projeto → Fuso horário: America/Sao_Paulo.
 *  2b. (opcional) Preencha INVESTIMENTOS e rode setup() para autorizar a planilha de investimentos.
 *  3. Implantar → Nova implantação (ou Gerenciar implantações → Nova versão)
 *       Tipo: App da Web | Executar como: Eu | Quem pode acessar: Qualquer pessoa
 *
 * "Qualquer pessoa" só significa que o app consegue chamar o script.
 * Nenhum dado sai sem uma sessão válida, e a sessão só é criada para
 * quem entrar com uma conta Google listada em USUARIOS.
 */

/* ===================== CONFIGURAÇÃO ===================== */

// ID do cliente OAuth criado no Google Cloud Console (tipo "Aplicativo da Web")
const CLIENT_ID = 'COLE-AQUI-O-ID-DO-CLIENTE.apps.googleusercontent.com';

// Quem pode entrar e o nome da aba de cada pessoa
const USUARIOS = {
  'seu-email@gmail.com': 'Maurício',
  'email-dela@gmail.com': 'Namorada'
};

// Registros feitos antes do login ficavam na aba "Registros".
// No primeiro acesso deste e-mail, essa aba é renomeada para a aba dele. Use '' para não migrar.
const MIGRAR_ABA_ANTIGA_PARA = 'seu-email@gmail.com';
const ABA_ANTIGA = 'Registros';

// Investimentos (opcional): planilha e aba onde ficam os lançamentos de investimento de cada pessoa.
// Quem não estiver aqui não vê a parte de investimentos no app.
// O ID da planilha está na URL dela: docs.google.com/spreadsheets/d/<ID>/edit
// Depois de preencher, rode setup() de novo pelo editor para autorizar o acesso à outra planilha.
const INVESTIMENTOS = {
  'seu-email@gmail.com': { planilha: 'COLE-AQUI-O-ID-DA-PLANILHA-DE-INVESTIMENTOS', aba: 'Lançamentos v2' }
};

// Por quantos dias o celular fica logado sem pedir login de novo (renova sozinho com o uso)
const SESSAO_DIAS = 180;

/* ======================================================== */

// Versão do script: o app avisa quando a publicada for mais antiga que a que ele espera.
// Aumente junto com SCRIPT_MIN no index.html sempre que o script ganhar campos novos.
const SCRIPT_VERSAO = 9;

const HEADERS = ['ID', 'Data', 'Descrição', 'Tipo', 'Categoria', 'Valor', 'Criado em', 'Situação', 'Avisos',
                 'Forma', 'Cartão', 'Vencimento da fatura', 'Parcela', 'Grupo da parcela', 'Recorrente'];
const COL_SITUACAO = 8; // coluna H (H em diante: Situação, Avisos, Forma, Cartão, Vencimento da fatura)
const AVISO_NOMES = { vespera: 'Dia anterior', dia: 'No dia' };
const INV_HEADERS = ['Data', 'Ativo', 'Banco', 'Tipo', 'Operação', 'Qtd', 'Preço Unit.', 'Taxas', 'Total', 'Moeda',
                     'Total R$', 'Mexe na conta', 'Observação', 'ID'];
const INV_OPS = ['Compra', 'Venda', 'Rendimento', 'Retirada', 'Taxa', 'Desdobramento', 'Transferência'];
const FORMAS = { pix: 'Pix', credito: 'Crédito', debito: 'Débito', boleto: 'Boleto', dinheiro: 'Dinheiro', fatura: 'Fatura do cartão' };

/* ---------- Endpoints ---------- */

function doGet() {
  return json_({ ok: true, message: 'API do app Minhas Contas. Acesse pelo app.' });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action;

    if (action === 'config') return json_({ ok: true, clientId: CLIENT_ID, versao: SCRIPT_VERSAO });
    if (action === 'login') return json_(Object.assign({ ok: true }, login_(body.credential)));

    const user = auth_(body.session);
    if (!user) return json_({ ok: false, code: 'auth', error: 'Sessão expirada. Entre novamente.' });

    if (action === 'logout') {
      removeSession_(body.session);
      return json_({ ok: true });
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const sh = sheetFor_(user);
      if (action === 'list') {
        const out = { ok: true, user: user, versao: SCRIPT_VERSAO, cartoes: getCartoes_(user), records: list_(sh) };
        if (body.inv) {
          try { out.inv = invList_(user); }          // null = esta pessoa não usa investimentos
          catch (err) { out.inv = null; out.invErro = String(err && err.message || err); }
          if (out.inv) {                              // cotações (aba "Cotações", fórmulas GOOGLEFINANCE)
            try { out.cot = cotacoes_(user, out.inv); }
            catch (err) { out.cotErro = String(err && err.message || err); }
          }
        }
        return json_(out);
      }
      if (action === 'cartoes') return json_({ ok: true, cartoes: setCartoes_(user, body.cartoes) });
      if (action === 'add' || action === 'update') return json_(Object.assign({ ok: true }, upsert_(sh, body.record || {})));
      if (action === 'delete') return json_(Object.assign({ ok: true }, delete_(sh, body.record || {})));
      // várias alterações numa chamada só (ex.: as parcelas de uma compra)
      if (action === 'batch') {
        const ops = Array.isArray(body.ops) ? body.ops.slice(0, 60) : [];
        let ish = null;
        const results = ops.map(function (op) {
          if (op.kind === 'inv') {                     // lançamento de investimento (outra planilha)
            ish = ish || invSheet_(user);
            if (!ish) throw new Error('Investimentos não configurados para ' + user.email + ' no script');
            if (op.action === 'delete') return invDelete_(ish, op.record || {});
            if (op.action === 'add' || op.action === 'update') return invUpsert_(ish, op.record || {});
            throw new Error('Ação desconhecida no lote');
          }
          if (op.action === 'delete') return delete_(sh, op.record || {});
          if (op.action === 'add' || op.action === 'update') return upsert_(sh, op.record || {});
          throw new Error('Ação desconhecida no lote');
        });
        return json_({ ok: true, results: results });
      }
    } finally {
      lock.releaseLock();
    }
    return json_({ ok: false, error: 'Ação desconhecida' });
  } catch (err) {
    return json_({ ok: false, code: err.auth ? 'auth' : undefined, error: String(err && err.message || err) });
  }
}

/* ---------- Login e sessões ---------- */

function login_(credential) {
  if (!credential) throw authError_('Login do Google ausente');
  if (CLIENT_ID.indexOf('COLE-AQUI') === 0) throw new Error('Preencha o CLIENT_ID no script');

  // O próprio Google confere a assinatura e a validade do token
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw authError_('Login do Google inválido. Tente de novo.');
  const info = JSON.parse(res.getContentText());

  if (info.aud !== CLIENT_ID) throw authError_('Este login não é deste app.');
  if (info.iss !== 'accounts.google.com' && info.iss !== 'https://accounts.google.com') throw authError_('Emissor inválido.');
  if (String(info.email_verified) !== 'true') throw authError_('E-mail do Google não verificado.');
  if (Number(info.exp) * 1000 < Date.now()) throw authError_('Login expirado. Tente de novo.');

  const email = String(info.email || '').toLowerCase();
  const nome = nomeDe_(email);
  if (!nome) throw authError_('O e-mail ' + email + ' não tem acesso. Inclua em USUARIOS no script.');

  const key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const props = PropertiesService.getScriptProperties();
  limparSessoesVencidas_(props);
  props.setProperty('sess_' + hash_(key), JSON.stringify({ email: email, exp: Date.now() + SESSAO_DIAS * 864e5 }));
  return { session: key, user: { email: email, nome: nome } };
}

function auth_(key) {
  if (!key) return null;
  const props = PropertiesService.getScriptProperties();
  const pk = 'sess_' + hash_(key);
  const raw = props.getProperty(pk);
  if (!raw) return null;
  const s = JSON.parse(raw);
  const nome = nomeDe_(s.email);
  if (s.exp < Date.now() || !nome) { props.deleteProperty(pk); return null; }
  // renova quando passou da metade do prazo
  if (s.exp - Date.now() < SESSAO_DIAS * 864e5 / 2) {
    s.exp = Date.now() + SESSAO_DIAS * 864e5;
    props.setProperty(pk, JSON.stringify(s));
  }
  return { email: s.email, nome: nome };
}

function removeSession_(key) {
  PropertiesService.getScriptProperties().deleteProperty('sess_' + hash_(key));
}

function limparSessoesVencidas_(props) {
  const all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sess_') !== 0) return;
    try { if (JSON.parse(all[k]).exp < Date.now()) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); }
  });
}

/** Rode pelo editor para deslogar todos os celulares (ex.: perdeu o aparelho). */
function revogarTodasAsSessoes() {
  const props = PropertiesService.getScriptProperties();
  Object.keys(props.getProperties()).forEach(function (k) {
    if (k.indexOf('sess_') === 0) props.deleteProperty(k);
  });
}

function nomeDe_(email) {
  const e = String(email || '').toLowerCase();
  for (const k in USUARIOS) if (k.toLowerCase() === e) return USUARIOS[k];
  return null;
}

// Guarda só o hash da chave: quem abrir as propriedades do script não consegue usá-la
function hash_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s));
}

function authError_(msg) {
  const e = new Error(msg);
  e.auth = true;
  return e;
}

/* ---------- Abas ---------- */

function sheetFor_(user) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(user.nome);
  if (!sh) {
    const antiga = ss.getSheetByName(ABA_ANTIGA);
    if (antiga && MIGRAR_ABA_ANTIGA_PARA && MIGRAR_ABA_ANTIGA_PARA.toLowerCase() === user.email) {
      antiga.setName(user.nome);
      sh = antiga;
    } else {
      sh = ss.insertSheet(user.nome);
    }
  }
  // abas criadas antes destes campos ganham os cabeçalhos novos
  if (sh.getLastRow() > 0) {
    for (let c = COL_SITUACAO; c <= HEADERS.length; c++) {
      if (sh.getRange(1, c).getValue() === '') sh.getRange(1, c).setValue(HEADERS[c - 1]).setFontWeight('bold');
    }
    sh.getRange('L:L').setNumberFormat('dd/mm/yyyy');
  }
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    sh.getRange('B:B').setNumberFormat('dd/mm/yyyy');
    sh.getRange('F:F').setNumberFormat('"R$" #,##0.00');
    sh.getRange('G:G').setNumberFormat('dd/mm/yyyy hh:mm');
  }
  return sh;
}

/* ---------- Registros ---------- */

// Cria ou atualiza (se o ID já existir), então reenviar o mesmo registro nunca duplica
function upsert_(sh, r) {
  const id = String(r.id || '').trim();
  const data = String(r.data || '');
  const tipo = String(r.tipo || '').toLowerCase();
  const valor = Number(r.valor);
  const descricao = String(r.descricao || '').trim();
  const categoria = String(r.categoria || '').trim();
  const pendente = String(r.situacao || 'pago') === 'pendente';
  const avisos = avisosTexto_(r.avisos);
  const forma = FORMAS[String(r.forma || '')] || '';
  const cartao = String(r.cartao || '').trim().slice(0, 40);
  const fatura = /^\d{4}-\d{2}-\d{2}$/.test(String(r.fatura || '')) ? parseDate_(String(r.fatura)) : '';
  // parcela "5/10" (texto, para a planilha não virar data) e o id que liga as parcelas da mesma compra
  const parcela = /^\d{1,2}\/\d{1,2}$/.test(String(r.parcela || '')) ? "'" + r.parcela : '';
  const grupo = String(r.grupo || '').slice(0, 40);
  const serie = String(r.serie || '').slice(0, 40); // id da série de uma conta que repete todo mês

  if (!id) throw new Error('ID ausente');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('Data inválida');
  if (tipo !== 'pagamento' && tipo !== 'recebimento') throw new Error('Tipo inválido');
  if (!(valor > 0)) throw new Error('Valor inválido');
  if (!descricao) throw new Error('Descrição vazia');

  const values = [
    parseDate_(data),
    safe_(descricao),
    tipo === 'pagamento' ? 'Pagamento' : 'Recebimento',
    safe_(categoria),
    Math.round(valor * 100) / 100
  ];

  const situacao = tipo === 'pagamento' ? (pendente ? 'A pagar' : 'Pago') : (pendente ? 'A receber' : 'Recebido');

  const row = findRow_(sh, id);
  if (row > 0) {
    sh.getRange(row, 2, 1, values.length).setValues([values]);
    sh.getRange(row, COL_SITUACAO, 1, 8).setValues([[situacao, avisos, forma, safe_(cartao), fatura, parcela, grupo, serie]]);
    return { id: id, updated: true };
  }
  sh.getRange(sh.getLastRow() + 1, 1, 1, HEADERS.length).setValues([[id].concat(values, [new Date(), situacao, avisos, forma, safe_(cartao), fatura, parcela, grupo, serie])]);
  return { id: id, created: true };
}

function delete_(sh, r) {
  const id = String(r.id || '').trim();
  if (!id) throw new Error('ID ausente');
  const row = findRow_(sh, id);
  if (row > 0) sh.deleteRow(row);
  return { id: id, deleted: row > 0 };
}

function findRow_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === id) return i + 2;
  }
  return -1;
}

function list_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  const tz = Session.getScriptTimeZone();
  const values = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const out = [];
  values.forEach(function (row, i) {
    if (!row[1] && !row[2] && !row[5]) return; // linha vazia
    // Linha digitada à mão na planilha: ganha um ID para poder ser editada/excluída pelo app
    if (!row[0]) {
      row[0] = Utilities.getUuid();
      sh.getRange(i + 2, 1).setValue(row[0]);
    }
    const d = row[1];
    out.push({
      id: String(row[0]),
      data: d instanceof Date ? Utilities.formatDate(d, tz, 'yyyy-MM-dd') : String(d),
      descricao: String(row[2] || ''),
      tipo: /^rec/i.test(String(row[3])) ? 'recebimento' : 'pagamento',
      categoria: String(row[4] || ''),
      valor: Number(row[5]) || 0,
      // vazio (registros antigos) conta como pago
      situacao: /^a /i.test(String(row[7] || '').trim()) ? 'pendente' : 'pago',
      avisos: avisosLista_(row[8]),
      forma: formaChave_(row[9]),
      cartao: String(row[10] || ''),
      fatura: row[11] instanceof Date ? Utilities.formatDate(row[11], tz, 'yyyy-MM-dd') : '',
      parcela: String(row[12] || '').replace(/^'/, ''),
      grupo: String(row[13] || ''),
      serie: String(row[14] || '')
    });
  });
  return out;
}

/* ---------- Investimentos ---------- */
// Transferência: mudança de lugar (banco/carteira) do mesmo ativo — uma linha saindo (qtd negativa) e outra entrando, com o custo junto.
// Colunas: A Data · B Ativo · C Banco · D Tipo · E Operação · F Qtd · G Preço Unit. · H Taxas · I Total (moeda do ativo)
//          J Moeda · K Total R$ · L Mexe na conta · M Observação · N ID
function invConf_(user) {
  for (const k in INVESTIMENTOS) if (k.toLowerCase() === user.email) return INVESTIMENTOS[k];
  return null;
}

function invSheet_(user) {
  const c = invConf_(user);
  if (!c || !c.planilha || c.planilha.indexOf('COLE-AQUI') === 0) return null;
  const ss = SpreadsheetApp.openById(c.planilha);
  let sh = ss.getSheetByName(c.aba || 'Lançamentos v2');
  if (!sh) {
    sh = ss.insertSheet(c.aba || 'Lançamentos v2');
    sh.appendRow(INV_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, INV_HEADERS.length).setFontWeight('bold');
  }
  return sh;
}

/* ---------- Cotações (GOOGLEFINANCE) ----------
 * Aba "Cotações" na planilha de investimentos: uma linha por ativo. O script inclui sozinho os ativos abertos
 * com o código sugerido; se algum vier errado, corrija a coluna "Código Google" (ou apague a linha para ignorar).
 * Para atualizar com a planilha fechada: Arquivo → Configurações → Cálculo → "Na alteração e a cada hora".
 */
const COT_ABA = 'Cotações';
const COT_HEADERS = ['Ativo', 'Código Google', 'Preço', 'Moeda', 'Preço R$', 'Último negócio'];
const COT_EQUIV = { WBTC: 'CURRENCY:BTCBRL', USDT: 'CURRENCY:USDBRL', USDC: 'CURRENCY:USDBRL' };

function cotSugestao_(ativo, tipo) {
  const a = String(ativo).trim().toUpperCase(), t = String(tipo || '');
  if (/renda fixa|previd|tesouro|cdb|lci|lca|caixinha|poupan/i.test(t)) return null;          // renda fixa: vale o saldo
  if (/cript|crypto/i.test(t)) {
    if (COT_EQUIV[a]) return { codigo: COT_EQUIV[a], moeda: 'BRL' };
    return /^[A-Z0-9]{2,10}$/.test(a) ? { codigo: 'CURRENCY:' + a + 'BRL', moeda: 'BRL' } : null;
  }
  if (/d[oó]lar|exterior|usd|rv\s*-/i.test(t)) return /^[A-Z.]{1,6}$/.test(a) ? { codigo: a, moeda: 'USD' } : null;
  return /^[A-Z]{4}\d{1,2}[A-Z]?$/.test(a) ? { codigo: 'BVMF:' + a, moeda: 'BRL' } : null;              // FIIs, ações, ETFs da B3
}

function cotacoes_(user, inv) {
  const ss = invSheet_(user).getParent();
  let cs = ss.getSheetByName(COT_ABA);
  if (!cs) {
    cs = ss.insertSheet(COT_ABA);
    cs.getRange(1, 1, 1, COT_HEADERS.length).setValues([COT_HEADERS]).setFontWeight('bold');
    cs.setFrozenRows(1);
  }
  // posição de cada ativo (mesma regra do app: rendimento só soma quantidade em cripto)
  const pos = {};
  inv.forEach(function (r) {
    const p = pos[r.ativo] || (pos[r.ativo] = { qtd: 0, tipo: r.tipo });
    if (r.op !== 'Rendimento' || /cript|crypto/i.test(r.tipo)) p.qtd += Number(r.qtd) || 0;
    if (r.tipo) p.tipo = r.tipo;
  });
  let last = cs.getLastRow();
  const tem = {};
  if (last >= 2) cs.getRange(2, 1, last - 1, 1).getValues().forEach(function (v) { tem[String(v[0]).trim().toUpperCase()] = true; });
  const novas = [];
  Object.keys(pos).forEach(function (a) {
    if (pos[a].qtd <= 1e-9 || tem[a.toUpperCase()]) return;
    const sug = cotSugestao_(a, pos[a].tipo);
    if (!sug) return;
    const n = last + 1 + novas.length;
    novas.push([a, sug.codigo, '=IFERROR(GOOGLEFINANCE(B' + n + '),"")', sug.moeda,
      '=IF(C' + n + '="","",IF(D' + n + '="BRL",C' + n + ',IFERROR(C' + n + '*GOOGLEFINANCE("CURRENCY:"&D' + n + '&"BRL"),"")))',
      '=IF(LEFT(B' + n + ',9)="CURRENCY:","",IFERROR(GOOGLEFINANCE(B' + n + ',"tradetime"),""))']);
  });
  if (novas.length) {
    cs.getRange(last + 1, 1, novas.length, COT_HEADERS.length).setValues(novas);
    cs.getRange(last + 1, 3, novas.length, 1).setNumberFormat('#,##0.00######');
    cs.getRange(last + 1, 5, novas.length, 1).setNumberFormat('#,##0.00######');
    cs.getRange(last + 1, 6, novas.length, 1).setNumberFormat('dd/mm/yyyy hh:mm');
    SpreadsheetApp.flush();
    last += novas.length;
  }
  const out = {}, tz = Session.getScriptTimeZone();
  if (last < 2) return out;
  cs.getRange(2, 1, last - 1, COT_HEADERS.length).getValues().forEach(function (v) {
    const a = String(v[0]).trim();
    if (!a) return;
    const brl = Number(v[4]), px = Number(v[2]);
    out[a] = { codigo: String(v[1] || ''), moeda: String(v[3] || 'BRL'),
      preco: v[4] !== '' && isFinite(brl) && brl > 0 ? brl : null,
      precoMoeda: v[2] !== '' && isFinite(px) && px > 0 ? px : null,
      data: v[5] instanceof Date ? Utilities.formatDate(v[5], tz, "yyyy-MM-dd'T'HH:mm") : null };
  });
  return out;
}

function invList_(user) {
  const sh = invSheet_(user);
  if (!sh) return null;
  const last = sh.getLastRow();
  if (last < 2) return [];
  const tz = Session.getScriptTimeZone();
  const values = sh.getRange(2, 1, last - 1, INV_HEADERS.length).getValues();
  const num = function (v) { const n = Number(v); return isFinite(n) ? n : 0; };
  const out = [];
  values.forEach(function (row, i) {
    if (!row[1]) return; // sem ativo = linha vazia
    if (!row[13]) {      // linha digitada à mão: ganha um ID para o app poder editar
      row[13] = Utilities.getUuid();
      sh.getRange(i + 2, 14).setValue(row[13]);
    }
    const d = row[0];
    const k = Number(row[10]);
    out.push({
      id: String(row[13]),
      data: d instanceof Date ? Utilities.formatDate(d, tz, 'yyyy-MM-dd') : String(d),
      ativo: String(row[1]).trim(), banco: String(row[2] || '').trim(), tipo: String(row[3] || '').trim(),
      op: String(row[4] || '').trim(), qtd: num(row[5]), preco: num(row[6]), taxas: num(row[7]), total: num(row[8]),
      moeda: String(row[9] || 'BRL').trim().toUpperCase() || 'BRL',
      totalBrl: row[10] === '' || !isFinite(k) ? null : k,
      mexe: /^s/i.test(String(row[11] || '').trim()),
      obs: String(row[12] || '')
    });
  });
  return out;
}

function invUpsert_(sh, r) {
  const id = String(r.id || '').trim();
  const data = String(r.data || '');
  const ativo = String(r.ativo || '').trim().slice(0, 60);
  const op = INV_OPS.filter(function (o) { return o.toLowerCase() === String(r.op || '').toLowerCase(); })[0];
  const n = function (v) { const x = Number(v); if (!isFinite(x)) throw new Error('Número inválido'); return x; };
  const qtd = n(r.qtd || 0), preco = n(r.preco || 0), taxas = n(r.taxas || 0);
  const moeda = /^[A-Za-z]{3,5}$/.test(String(r.moeda || '')) ? String(r.moeda).toUpperCase() : 'BRL';
  if (!id) throw new Error('ID ausente');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('Data inválida');
  if (!ativo) throw new Error('Ativo vazio');
  if (!op) throw new Error('Operação inválida');
  const total = Math.round((qtd * preco + taxas) * 100) / 100;

  let row = findInvRow_(sh, id);
  const isNew = row < 0;
  if (isNew) row = sh.getLastRow() + 1;
  // Total R$: em reais é o próprio total; em outra moeda usa o câmbio informado ou o do dia (GOOGLEFINANCE)
  let totalBrl = total;
  if (moeda !== 'BRL') {
    const tb = Number(r.totalBrl);
    totalBrl = r.totalBrl !== null && r.totalBrl !== '' && r.totalBrl !== undefined && isFinite(tb) ? Math.round(tb * 100) / 100
      : '=IFERROR(LET(g,GOOGLEFINANCE("CURRENCY:"&J' + row + '&"BRL","close",A' + row + '-7,A' + row + '),ROUND(I' + row + '*INDEX(g,ROWS(g),2),2)),ROUND(I' + row + '*GOOGLEFINANCE("CURRENCY:"&J' + row + '&"BRL"),2))';
  }
  const values = [parseDate_(data), safe_(ativo), safe_(String(r.banco || '').trim().slice(0, 40)), safe_(String(r.tipo || '').trim().slice(0, 40)),
    op, qtd, preco, taxas, total, moeda, totalBrl, r.mexe ? 'Sim' : 'Não', safe_(String(r.obs || '').trim().slice(0, 200)), id];
  const rg = sh.getRange(row, 1, 1, INV_HEADERS.length);
  rg.setValues([values]);
  if (isNew) rg.setNumberFormats([['dd/mm/yyyy', '@', '@', '@', '@', '#,##0.########', '#,##0.00###', '#,##0.00', '#,##0.00', '@', '#,##0.00', '@', '@', '@']]);
  return { id: id, created: isNew, updated: !isNew };
}

function invDelete_(sh, r) {
  const id = String(r.id || '').trim();
  if (!id) throw new Error('ID ausente');
  const row = findInvRow_(sh, id);
  if (row > 0) sh.deleteRow(row);
  return { id: id, deleted: row > 0 };
}

function findInvRow_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const ids = sh.getRange(2, 14, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return -1;
}

/* ---------- Forma de pagamento e cartões ---------- */

function formaChave_(texto) {
  const t = String(texto || '').trim().toLowerCase();
  for (const k in FORMAS) if (FORMAS[k].toLowerCase() === t) return k;
  return '';
}

// Cartões de cada pessoa ficam nas propriedades do script: [{ id, nome, fecha, vence }]
function getCartoes_(user) {
  const raw = PropertiesService.getScriptProperties().getProperty('cartoes_' + user.email);
  try { return raw ? JSON.parse(raw) : []; } catch (e) { return []; }
}

function setCartoes_(user, lista) {
  if (!Array.isArray(lista) || lista.length > 15) throw new Error('Lista de cartões inválida');
  const dia = function (n) { n = Math.round(Number(n)); if (!(n >= 1 && n <= 31)) throw new Error('Dia inválido'); return n; };
  const limpa = lista.map(function (c) {
    const nome = String(c.nome || '').trim().slice(0, 40);
    if (!nome) throw new Error('Cartão sem nome');
    return { id: String(c.id || Utilities.getUuid()).slice(0, 40), nome: nome, fecha: dia(c.fecha), vence: dia(c.vence) };
  });
  PropertiesService.getScriptProperties().setProperty('cartoes_' + user.email, JSON.stringify(limpa));
  return limpa;
}

/* ---------- Avisos ---------- */

// ['vespera','dia'] -> "Dia anterior, No dia"; lista vazia -> "Nenhum"
function avisosTexto_(lista) {
  if (!Array.isArray(lista)) return '';
  const nomes = ['vespera', 'dia'].filter(function (k) { return lista.indexOf(k) >= 0; })
    .map(function (k) { return AVISO_NOMES[k]; });
  return nomes.length ? nomes.join(', ') : 'Nenhum';
}

// célula vazia (registros antigos) -> null: o app trata como "os dois"
function avisosLista_(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  const out = [];
  if (/anterior/i.test(t)) out.push('vespera');
  if (/no dia/i.test(t)) out.push('dia');
  return out;
}

/* ---------- Utilitários ---------- */

function parseDate_(s) {
  const p = s.split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2], 12, 0, 0); // meio-dia evita virar o dia por fuso
}

// Impede que textos começando com = + - @ sejam interpretados como fórmula
function safe_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Rode uma vez pelo editor (▶ Executar) para autorizar o script (planilha + acesso externo). */
function setup() {
  SpreadsheetApp.getActiveSpreadsheet().getName();
  Object.keys(INVESTIMENTOS).forEach(function (k) {
    const c = INVESTIMENTOS[k];
    if (c.planilha && c.planilha.indexOf('COLE-AQUI') !== 0) SpreadsheetApp.openById(c.planilha).getName();
  });
  UrlFetchApp.fetch('https://www.googleapis.com/generate_204', { muteHttpExceptions: true });
  PropertiesService.getScriptProperties().getKeys();
}
