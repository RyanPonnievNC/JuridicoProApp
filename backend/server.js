// Carrega as variaveis do arquivo .env (senha do banco, porta, etc.)
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const { iniciarBanco, banco } = require('./db');

// Valores aceitos pelos campos area e status
const AREAS = ['', 'trabalhista', 'civel', 'familia', 'criminal', 'tributario'];
const STATUS = ['ATIVO', 'FINALIZADO', 'SUSPENSO'];

// Colunas devolvidas ao site (data_criacao vira dataCriacao, como no model do Angular)
const COLUNAS = 'id, user_id, numero, cliente, descricao, area, status, data_criacao AS dataCriacao';

const app = express();

app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});

// Rate limiter: 5 tentativas de login por minuto (por IP)
const loginAttempts = new Map();
function rateLimitLogin(req, res, next) {
  const ip = req.ip;
  const agora = Date.now();
  const tentativas = loginAttempts.get(ip) || { count: 0, reset: agora + 60000 };

  if (agora > tentativas.reset) {
    tentativas.count = 0;
    tentativas.reset = agora + 60000;
  }

  if (tentativas.count >= 5) {
    return res.status(429).json({ erro: 'Muitas tentativas. Tente novamente em um minuto.' });
  }

  tentativas.count++;
  loginAttempts.set(ip, tentativas);
  next();
}

// Quais enderecos do site podem chamar esta API
const origens = (process.env.CORS_ORIGIN || 'http://localhost:4200')
  .split(',')
  .map(origem => origem.trim());

app.use(cors({ origin: origens }));
app.use(express.json());

// Confere e limpa os dados recebidos.
function validar(corpo) {
  const dados = {
    cliente: String(corpo?.cliente ?? '').trim(),
    descricao: String(corpo?.descricao ?? '').trim(),
    area: String(corpo?.area ?? '').trim(),
    status: String(corpo?.status ?? '').trim()
  };

  if (!dados.cliente || dados.cliente.length > 150) {
    return { erro: 'O nome do cliente é obrigatório (até 150 caracteres).' };
  }
  if (dados.descricao.length > 5000) {
    return { erro: 'A descrição é grande demais (máximo de 5000 caracteres).' };
  }
  if (!AREAS.includes(dados.area)) {
    return { erro: 'Área inválida.' };
  }
  if (!STATUS.includes(dados.status)) {
    return { erro: 'Status inválido.' };
  }

  return { dados };
}

// Valida propriedade: verifica se o processo pertence ao user_id informado
async function verificarPropriedade(id, userId) {
  const [linhas] = await banco().query('SELECT id FROM processos WHERE id = ? AND user_id = ?', [id, userId]);
  return linhas.length > 0;
}

function lerId(req) {
  const id = Number(req.params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function rota(funcao) {
  return async (req, res) => {
    try {
      const userId = req.headers['x-user-id'];
      if (!userId) return res.status(401).json({ erro: 'Usuário não autenticado.' });
      await funcao(req, res, userId);
    } catch (erro) {
      console.error('Erro na rota', req.method, req.originalUrl, '-', erro.message);
      res.status(500).json({ erro: 'Erro interno do servidor.' });
    }
  };
}

async function proximoNumero(conexao) {
  const ano = new Date().getFullYear();
  const [linhas] = await conexao.query(
    `SELECT MAX(CAST(SUBSTRING_INDEX(numero, '-', 1) AS UNSIGNED)) AS ultimo
       FROM processos
      WHERE numero REGEXP ?`,
    [`^[0-9]+-${ano}$`]
  );
  const proximo = Number(linhas[0].ultimo ?? 0) + 1;
  return `${String(proximo).padStart(4, '0')}-${ano}`;
}

app.post('/api/login', rateLimitLogin, (req, res) => {
  res.status(200).json({ mensagem: 'Login processado.' });
});

app.get('/api/processos', rota(async (req, res, userId) => {
  const [linhas] = await banco().query(`SELECT ${COLUNAS} FROM processos WHERE user_id = ? ORDER BY id DESC`, [userId]);
  res.json(linhas);
}));

app.get('/api/processos/:id', rota(async (req, res, userId) => {
  const id = lerId(req);
  if (id === null) return res.status(400).json({ erro: 'Id inválido.' });
  if (!(await verificarPropriedade(id, userId))) return res.status(403).json({ erro: 'Acesso negado.' });

  const [linhas] = await banco().query(`SELECT ${COLUNAS} FROM processos WHERE id = ?`, [id]);
  res.json(linhas[0]);
}));

app.post('/api/processos', rota(async (req, res, userId) => {
  const { dados, erro } = validar(req.body);
  if (erro) return res.status(400).json({ erro });

  const conexao = await banco().getConnection();
  try {
    const [[trava]] = await conexao.query("SELECT GET_LOCK('numero_processo', 10) AS ok");
    if (Number(trava.ok) !== 1) return res.status(503).json({ erro: 'Servidor ocupado.' });

    try {
      const numero = await proximoNumero(conexao);
      const [resultado] = await conexao.query(
        'INSERT INTO processos (user_id, numero, cliente, descricao, area, status) VALUES (?, ?, ?, ?, ?, ?)',
        [userId, numero, dados.cliente, dados.descricao, dados.area, dados.status]
      );
      const [linhas] = await conexao.query(`SELECT ${COLUNAS} FROM processos WHERE id = ?`, [resultado.insertId]);
      res.status(201).json(linhas[0]);
    } finally {
      await conexao.query("SELECT RELEASE_LOCK('numero_processo')");
    }
  } finally {
    conexao.release();
  }
}));

app.put('/api/processos/:id', rota(async (req, res, userId) => {
  const id = lerId(req);
  if (id === null) return res.status(400).json({ erro: 'Id inválido.' });
  if (!(await verificarPropriedade(id, userId))) return res.status(403).json({ erro: 'Acesso negado.' });

  const { dados, erro } = validar(req.body);
  if (erro) return res.status(400).json({ erro });

  await banco().query(
    'UPDATE processos SET cliente = ?, descricao = ?, area = ?, status = ? WHERE id = ?',
    [dados.cliente, dados.descricao, dados.area, dados.status, id]
  );
  const [linhas] = await banco().query(`SELECT ${COLUNAS} FROM processos WHERE id = ?`, [id]);
  res.json(linhas[0]);
}));

app.delete('/api/processos/:id', rota(async (req, res, userId) => {
  const id = lerId(req);
  if (id === null) return res.status(400).json({ erro: 'Id inválido.' });
  if (!(await verificarPropriedade(id, userId))) return res.status(403).json({ erro: 'Acesso negado.' });

  await banco().query('DELETE FROM processos WHERE id = ?', [id]);
  res.status(204).end();
}));

const porta = Number(process.env.PORT || 3000);
const endereco = process.env.HOST || '127.0.0.1';

iniciarBanco().then(() => {
  app.listen(porta, endereco, () => {
    console.log(`API rodando em http://${endereco}:${porta}`);
  });
}).catch(erro => {
  console.error('Erro:', erro.message);
  process.exit(1);
});
