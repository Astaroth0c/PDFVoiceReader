const express = require('express');
const cors = require('cors');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const fs = require('fs');
const path = require('path');
const { parseDocument } = require('./parser');

const app = express();
const PORT = process.env.PORT || 3000;

// Garantir que as pastas de dados existam
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Servir arquivos estáticos do Frontend
app.use(express.static(path.join(__dirname, 'public')));

// --- BANCO DE DADOS HÍBRIDO (SQLite / Fallback JSON) ---
const DB_JSON_PATH = path.join(DATA_DIR, 'db.json');
let dbInstance = null;
let useSqlite = false;

function readJsonDb() {
    if (!fs.existsSync(DB_JSON_PATH)) {
        return { documents: [], bookmarks: [], annotations: [], settings: {} };
    }
    try {
        return JSON.parse(fs.readFileSync(DB_JSON_PATH, 'utf8'));
    } catch (err) {
        console.error("Erro ao ler JSON DB, resetando...", err);
        return { documents: [], bookmarks: [], annotations: [], settings: {} };
    }
}

function writeJsonDb(data) {
    try {
        fs.writeFileSync(DB_JSON_PATH, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
        console.error("Erro ao escrever no JSON DB:", err);
    }
}

function initializeSqliteTables() {
    dbInstance.serialize(() => {
        dbInstance.run(`CREATE TABLE IF NOT EXISTS documents (
            id TEXT PRIMARY KEY,
            fileName TEXT,
            fileSize INTEGER,
            totalPages INTEGER,
            lastReadIndex INTEGER,
            lastReadDate TEXT,
            pages TEXT,
            sentences TEXT,
            pageMap TEXT
        )`);
        
        dbInstance.run(`CREATE TABLE IF NOT EXISTS bookmarks (
            docId TEXT,
            sentenceIndex INTEGER,
            text TEXT,
            createdDate TEXT,
            PRIMARY KEY (docId, sentenceIndex)
        )`);
        
        dbInstance.run(`CREATE TABLE IF NOT EXISTS annotations (
            docId TEXT,
            sentenceIndex INTEGER,
            color TEXT,
            note TEXT,
            createdDate TEXT,
            PRIMARY KEY (docId, sentenceIndex)
        )`);
        
        dbInstance.run(`CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT
        )`);
    });
}

// Inicializar Conexão de Banco de Dados (Promise para sincronização no boot)
const dbPromise = new Promise((resolve) => {
    try {
        const sqlite3 = require('sqlite3').verbose();
        const dbPath = path.join(DATA_DIR, 'database.sqlite');
        dbInstance = new sqlite3.Database(dbPath, (err) => {
            if (err) {
                console.warn("Nao foi possivel conectar ao SQLite. Usando JSON de fallback.", err.message);
                useSqlite = false;
                resolve();
            } else {
                console.log("Conectado ao banco de dados SQLite com sucesso.");
                useSqlite = true;
                initializeSqliteTables();
                resolve();
            }
        });
    } catch (e) {
        console.warn("Modulo sqlite3 nao esta disponivel ou nao pode ser carregado. Usando JSON de fallback.");
        useSqlite = false;
        resolve();
    }
});

const db = {
    async getDocuments() {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.all("SELECT id, fileName, fileSize, totalPages, lastReadIndex, lastReadDate FROM documents ORDER BY lastReadDate DESC", [], (err, rows) => {
                    if (err) reject(err);
                    else resolve(rows);
                });
            });
        } else {
            const data = readJsonDb();
            return [...data.documents]
                .sort((a, b) => new Date(b.lastReadDate) - new Date(a.lastReadDate))
                .map(d => ({
                    id: d.id,
                    fileName: d.fileName,
                    fileSize: d.fileSize,
                    totalPages: d.totalPages,
                    lastReadIndex: d.lastReadIndex,
                    lastReadDate: d.lastReadDate
                }));
        }
    },
    async getDocument(id) {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.get("SELECT * FROM documents WHERE id = ?", [id], (err, row) => {
                    if (err) reject(err);
                    else if (!row) resolve(null);
                    else {
                        try {
                            row.pages = JSON.parse(row.pages);
                            row.sentences = JSON.parse(row.sentences);
                            row.pageMap = JSON.parse(row.pageMap);
                            resolve(row);
                        } catch (e) {
                            reject(new Error("Erro ao parsear dados estruturados do documento no SQLite: " + e.message));
                        }
                    }
                });
            });
        } else {
            const data = readJsonDb();
            const doc = data.documents.find(d => d.id === id);
            return doc ? JSON.parse(JSON.stringify(doc)) : null; // deep copy
        }
    },
    async saveDocument(doc) {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                const stmt = dbInstance.prepare(`INSERT OR REPLACE INTO documents 
                    (id, fileName, fileSize, totalPages, lastReadIndex, lastReadDate, pages, sentences, pageMap) 
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
                stmt.run(
                    doc.id,
                    doc.fileName,
                    doc.fileSize,
                    doc.totalPages,
                    doc.lastReadIndex,
                    doc.lastReadDate,
                    JSON.stringify(doc.pages),
                    JSON.stringify(doc.sentences),
                    JSON.stringify(doc.pageMap),
                    (err) => {
                        if (err) reject(err);
                        else resolve(doc.id);
                    }
                );
            });
        } else {
            const data = readJsonDb();
            const index = data.documents.findIndex(d => d.id === doc.id);
            if (index > -1) {
                data.documents[index] = doc;
            } else {
                data.documents.push(doc);
            }
            writeJsonDb(data);
            return doc.id;
        }
    },
    async updateProgress(id, lastReadIndex) {
        const lastReadDate = new Date().toISOString();
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.run("UPDATE documents SET lastReadIndex = ?, lastReadDate = ? WHERE id = ?", [lastReadIndex, lastReadDate, id], (err) => {
                    if (err) reject(err);
                    else resolve();
                });
            });
        } else {
            const data = readJsonDb();
            const doc = data.documents.find(d => d.id === id);
            if (doc) {
                doc.lastReadIndex = lastReadIndex;
                doc.lastReadDate = lastReadDate;
                writeJsonDb(data);
            }
        }
    },
    async deleteDocument(id) {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.serialize(() => {
                    dbInstance.run("DELETE FROM documents WHERE id = ?", [id]);
                    dbInstance.run("DELETE FROM bookmarks WHERE docId = ?", [id]);
                    dbInstance.run("DELETE FROM annotations WHERE docId = ?", [id]);
                    resolve();
                });
            });
        } else {
            const data = readJsonDb();
            data.documents = data.documents.filter(d => d.id !== id);
            data.bookmarks = data.bookmarks.filter(b => b.docId !== id);
            data.annotations = data.annotations.filter(a => a.docId !== id);
            writeJsonDb(data);
        }
    },
    async getBookmarks(docId) {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.all("SELECT sentenceIndex, text, createdDate FROM bookmarks WHERE docId = ? ORDER BY sentenceIndex ASC", [docId], (err, rows) => {
                    if (err) reject(err);
                    else resolve(rows);
                });
            });
        } else {
            const data = readJsonDb();
            return data.bookmarks
                .filter(b => b.docId === docId)
                .map(b => ({
                    sentenceIndex: b.sentenceIndex,
                    text: b.text,
                    createdDate: b.createdDate
                }))
                .sort((a, b) => a.sentenceIndex - b.sentenceIndex);
        }
    },
    async addBookmark(docId, sentenceIndex, text) {
        const createdDate = new Date().toISOString();
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.run(`INSERT OR REPLACE INTO bookmarks (docId, sentenceIndex, text, createdDate) VALUES (?, ?, ?, ?)`, 
                    [docId, sentenceIndex, text, createdDate], (err) => {
                        if (err) reject(err);
                        else resolve();
                    });
            });
        } else {
            const data = readJsonDb();
            const existsIndex = data.bookmarks.findIndex(b => b.docId === docId && b.sentenceIndex === sentenceIndex);
            if (existsIndex > -1) {
                data.bookmarks[existsIndex].text = text;
                data.bookmarks[existsIndex].createdDate = createdDate;
            } else {
                data.bookmarks.push({ docId, sentenceIndex, text, createdDate });
            }
            writeJsonDb(data);
        }
    },
    async deleteBookmark(docId, sentenceIndex) {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.run("DELETE FROM bookmarks WHERE docId = ? AND sentenceIndex = ?", [docId, sentenceIndex], (err) => {
                    if (err) reject(err);
                    else resolve();
                });
            });
        } else {
            const data = readJsonDb();
            data.bookmarks = data.bookmarks.filter(b => !(b.docId === docId && b.sentenceIndex === sentenceIndex));
            writeJsonDb(data);
        }
    },
    async getAnnotations(docId) {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.all("SELECT sentenceIndex, color, note, createdDate FROM annotations WHERE docId = ? ORDER BY sentenceIndex ASC", [docId], (err, rows) => {
                    if (err) reject(err);
                    else resolve(rows);
                });
            });
        } else {
            const data = readJsonDb();
            return data.annotations
                .filter(a => a.docId === docId)
                .map(a => ({
                    sentenceIndex: a.sentenceIndex,
                    color: a.color,
                    note: a.note,
                    createdDate: a.createdDate
                }))
                .sort((a, b) => a.sentenceIndex - b.sentenceIndex);
        }
    },
    async saveAnnotation(docId, sentenceIndex, color, note) {
        const createdDate = new Date().toISOString();
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.run(`INSERT OR REPLACE INTO annotations (docId, sentenceIndex, color, note, createdDate) VALUES (?, ?, ?, ?, ?)`,
                    [docId, sentenceIndex, color, note, createdDate], (err) => {
                        if (err) reject(err);
                        else resolve();
                    });
            });
        } else {
            const data = readJsonDb();
            const index = data.annotations.findIndex(a => a.docId === docId && a.sentenceIndex === sentenceIndex);
            if (index > -1) {
                data.annotations[index].color = color;
                data.annotations[index].note = note;
                data.annotations[index].createdDate = createdDate;
            } else {
                data.annotations.push({ docId, sentenceIndex, color, note, createdDate });
            }
            writeJsonDb(data);
        }
    },
    async deleteAnnotation(docId, sentenceIndex) {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.run("DELETE FROM annotations WHERE docId = ? AND sentenceIndex = ?", [docId, sentenceIndex], (err) => {
                    if (err) reject(err);
                    else resolve();
                });
            });
        } else {
            const data = readJsonDb();
            data.annotations = data.annotations.filter(a => !(a.docId === docId && a.sentenceIndex === sentenceIndex));
            writeJsonDb(data);
        }
    },
    async getSettings() {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.all("SELECT key, value FROM settings", [], (err, rows) => {
                    if (err) reject(err);
                    else {
                        const settings = {};
                        rows.forEach(r => {
                            try { settings[r.key] = JSON.parse(r.value); } catch(e) { settings[r.key] = r.value; }
                        });
                        resolve(settings);
                    }
                });
            });
        } else {
            const data = readJsonDb();
            return data.settings || {};
        }
    },
    async saveSettings(settings) {
        if (useSqlite) {
            return new Promise((resolve, reject) => {
                dbInstance.serialize(() => {
                    const stmt = dbInstance.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)");
                    Object.keys(settings).forEach(k => {
                        stmt.run(k, JSON.stringify(settings[k]));
                    });
                    stmt.finalize((err) => {
                        if (err) reject(err);
                        else resolve();
                    });
                });
            });
        } else {
            const data = readJsonDb();
            data.settings = { ...data.settings, ...settings };
            writeJsonDb(data);
        }
    }
};

// --- LIMPEZA DE TEXTO E SEPARAÇÃO ---
function cleanSpacedText(text) {
    if (!text) return "";
    
    // Une palavras cortadas no final da linha (ex: de- \n senvolvimento -> desenvolvimento)
    let clean = text.replace(/-\r?\n\s*/g, '');
    
    // Substitui quebras de linha por espaço
    clean = clean.replace(/\r?\n/g, ' ');
    
    // Resolve o problema de letras com espaços extras se for detectado padrão espaçado
    // Exemplo: "G R I M O R I O" -> "GRIMORIO"
    // Heurística: se a quantidade de espaços entre caracteres únicos for alta
    const words = clean.trim().split(/\s+/);
    const singleLetterWords = words.filter(w => w.length === 1 && /[a-zA-Z]/.test(w));
    if (singleLetterWords.length > words.length * 0.35 && words.length > 15) {
        // Junta letras individuais separadas por espaços, preservando espaços maiores (limite de palavras)
        clean = clean.replace(/(?<=\b[a-zA-Z])\s+(?=[a-zA-Z]\b)/g, '');
    }
    
    // Remove múltiplos espaços sequenciais
    return clean.replace(/\s+/g, ' ').trim();
}

function splitIntoSentences(text) {
    if (!text) return [];
    // Regex inteligente para sentenças: divide em . ! ? desde que seguidos de espaço/aspas ou fim de texto
    const sentences = text.match(/[^.!?]+[.!?]+["']?|[^.!?]+$/g) || [text];
    return sentences
        .map(s => s.trim())
        .filter(s => s.length > 1);
}

// --- CONFIGURAÇÃO DE ROTAS (APIs) ---
const upload = multer({ dest: UPLOADS_DIR });

// Upload de Documento (Multiformato)
app.post('/api/upload', upload.single('pdf'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
        }
        
        const filePath = req.file.path;
        const fileOriginalName = req.file.originalname;
        
        // Processa o documento conforme a extensão usando o parser unificado
        const doc = await parseDocument(filePath, fileOriginalName);
        
        const docId = Date.now().toString();
        const ext = path.extname(fileOriginalName).toLowerCase();
        const finalPath = path.join(UPLOADS_DIR, `${docId}${ext}`);
        fs.renameSync(filePath, finalPath);
        
        doc.id = docId;
        
        await db.saveDocument(doc);
        
        res.json({
            id: doc.id,
            fileName: doc.fileName,
            fileSize: doc.fileSize,
            totalPages: doc.totalPages,
            lastReadIndex: doc.lastReadIndex,
            lastReadDate: doc.lastReadDate,
            pages: doc.pages.map(p => ({ pageNum: p.pageNum, ocrRequired: p.ocrRequired, ocrDone: p.ocrDone, sentenceCount: p.sentences.length }))
        });
        
    } catch (error) {
        console.error("Erro no upload do documento:", error);
        res.status(500).json({ error: 'Erro interno ao extrair e analisar o texto do documento: ' + error.message });
    }
});

// Lista de Documentos Recentes (Sem o texto completo para performance)
app.get('/api/documents', async (req, res) => {
    try {
        const documents = await db.getDocuments();
        res.json(documents);
    } catch (error) {
        res.status(500).json({ error: 'Erro ao buscar documentos.' });
    }
});

// Obter Detalhes de um Documento (Com texto e sentenças)
app.get('/api/documents/:id', async (req, res) => {
    try {
        const doc = await db.getDocument(req.params.id);
        if (!doc) {
            return res.status(404).json({ error: 'Documento não encontrado.' });
        }
        res.json(doc);
    } catch (error) {
        res.status(500).json({ error: 'Erro ao buscar o documento.' });
    }
});

// Excluir Documento
app.delete('/api/documents/:id', async (req, res) => {
    try {
        const docId = req.params.id;
        
        // Remove arquivo físico buscando com qualquer extensão compatível
        const files = fs.readdirSync(UPLOADS_DIR);
        const matchedFile = files.find(f => f.startsWith(docId));
        if (matchedFile) {
            fs.unlinkSync(path.join(UPLOADS_DIR, matchedFile));
        }
        
        await db.deleteDocument(docId);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao excluir o documento.' });
    }
});

// Atualizar OCR de Página Específica (Chamada Híbrida do Cliente)
app.put('/api/documents/:id/pages/:pageNum', async (req, res) => {
    try {
        const { id, pageNum } = req.params;
        const { text } = req.body;
        const pageNumber = parseInt(pageNum);
        
        if (!text || text.trim() === '') {
            return res.status(400).json({ error: 'Texto extraido nao pode ser vazio.' });
        }
        
        const doc = await db.getDocument(id);
        if (!doc) {
            return res.status(404).json({ error: 'Documento não encontrado.' });
        }
        
        const targetPage = doc.pages.find(p => p.pageNum === pageNumber);
        if (!targetPage) {
            return res.status(404).json({ error: 'Página não encontrada no documento.' });
        }
        
        const pageTextClean = cleanSpacedText(text);
        const pageSentences = splitIntoSentences(pageTextClean);
        
        targetPage.text = pageTextClean;
        targetPage.sentences = pageSentences;
        targetPage.ocrDone = true;
        targetPage.ocrRequired = false;
        
        // Recompilar arrays gerais em ordem correta
        const sentences = [];
        const pageMap = [];
        
        doc.pages.forEach(p => {
            p.sentences.forEach(s => {
                sentences.push(s);
                pageMap.push(p.pageNum);
            });
        });
        
        doc.sentences = sentences;
        doc.pageMap = pageMap;
        
        await db.saveDocument(doc);
        
        res.json({
            id: doc.id,
            fileName: doc.fileName,
            fileSize: doc.fileSize,
            totalPages: doc.totalPages,
            lastReadIndex: doc.lastReadIndex,
            lastReadDate: doc.lastReadDate,
            pages: doc.pages.map(p => ({ pageNum: p.pageNum, ocrRequired: p.ocrRequired, ocrDone: p.ocrDone, sentenceCount: p.sentences.length })),
            sentences: doc.sentences,
            pageMap: doc.pageMap
        });
        
    } catch (error) {
        console.error("Erro ao salvar OCR da página:", error);
        res.status(500).json({ error: 'Erro ao salvar o texto extraído.' });
    }
});

// Obter arquivo original do livro/pdf (Para renderizar no client)
app.get('/api/documents/:id/pdf', async (req, res) => {
    try {
        // Encontra o arquivo físico correspondente
        const files = fs.readdirSync(UPLOADS_DIR);
        const matchedFile = files.find(f => f.startsWith(req.params.id));
        if (!matchedFile) {
            return res.status(404).json({ error: 'Arquivo original não encontrado.' });
        }
        res.sendFile(path.join(UPLOADS_DIR, matchedFile));
    } catch (error) {
        res.status(500).json({ error: 'Erro ao buscar o arquivo original.' });
    }
});

// Salvar Progresso de Leitura
app.put('/api/documents/:id/progress', async (req, res) => {
    try {
        const { lastReadIndex } = req.body;
        await db.updateProgress(req.params.id, parseInt(lastReadIndex));
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao salvar progresso.' });
    }
});

// --- APIS DE MARCADORES ---
app.get('/api/documents/:id/bookmarks', async (req, res) => {
    try {
        const bookmarks = await db.getBookmarks(req.params.id);
        res.json(bookmarks);
    } catch (error) {
        res.status(500).json({ error: 'Erro ao obter marcadores.' });
    }
});

app.post('/api/documents/:id/bookmarks', async (req, res) => {
    try {
        const { sentenceIndex, text } = req.body;
        await db.addBookmark(req.params.id, parseInt(sentenceIndex), text);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao salvar marcador.' });
    }
});

app.delete('/api/documents/:id/bookmarks/:sentenceIndex', async (req, res) => {
    try {
        await db.deleteBookmark(req.params.id, parseInt(req.params.sentenceIndex));
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao excluir marcador.' });
    }
});

// --- APIS DE ANOTAÇÕES / DESTAQUES ---
app.get('/api/documents/:id/annotations', async (req, res) => {
    try {
        const annotations = await db.getAnnotations(req.params.id);
        res.json(annotations);
    } catch (error) {
        res.status(500).json({ error: 'Erro ao obter anotações.' });
    }
});

app.post('/api/documents/:id/annotations', async (req, res) => {
    try {
        const { sentenceIndex, color, note } = req.body;
        await db.saveAnnotation(req.params.id, parseInt(sentenceIndex), color, note);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao salvar anotação.' });
    }
});

app.delete('/api/documents/:id/annotations/:sentenceIndex', async (req, res) => {
    try {
        await db.deleteAnnotation(req.params.id, parseInt(req.params.sentenceIndex));
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao excluir anotação.' });
    }
});

// --- APIS DE CONFIGURAÇÕES ---
app.get('/api/settings', async (req, res) => {
    try {
        const settings = await db.getSettings();
        res.json(settings);
    } catch (error) {
        res.status(500).json({ error: 'Erro ao obter configurações.' });
    }
});

app.post('/api/settings', async (req, res) => {
    try {
        await db.saveSettings(req.body);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao salvar configurações.' });
    }
});

// Rota coringa para SPA (serve o index.html em qualquer rota desconhecida de navegação)
app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Iniciar o Servidor com busca de porta disponível
const startServer = (port) => {
    const server = app.listen(port, () => {
        const url = `http://localhost:${port}`;
        console.log(`\n======================================================`);
        console.log(`PDF Voice Reader Pro v2 está ativo em:`);
        console.log(`👉 ${url}`);
        console.log(`Modo de Banco de Dados: ${useSqlite ? 'SQLite3 🗄️' : 'JSON File 📄'}`);
        console.log(`======================================================\n`);

        // Abrir navegador automaticamente
        try {
            const { exec } = require('child_process');
            const startCmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
            exec(`${startCmd} ${url}`);
        } catch (e) {
            console.warn("Não foi possível abrir o navegador automaticamente:", e.message);
        }
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.log(`Porta ${port} ocupada, tentando porta ${port + 1}...`);
            startServer(port + 1);
        } else {
            console.error("Erro ao iniciar servidor Express:", err);
        }
    });
};

// Aguardar o banco de dados inicializar antes de ativar o servidor Express
dbPromise.then(() => {
    startServer(PORT);
});
