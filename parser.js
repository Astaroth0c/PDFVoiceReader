const fs = require('fs');
const path = require('path');
const pdfParse = require('pdf-parse');
const WordExtractor = require("word-extractor");
const AdmZip = require("adm-zip");
const { exec } = require('child_process');

// --- AUXILIARY TEXT CLEANING & SPLITTING ---
function cleanSpacedText(text) {
    if (!text) return "";
    
    // Une palavras cortadas no final da linha (ex: de- \n senvolvimento -> desenvolvimento)
    let clean = text.replace(/-\r?\n\s*/g, '');
    
    // Substitui quebras de linha por espaço
    clean = clean.replace(/\r?\n/g, ' ');
    
    // Resolve o problema de letras com espaços extras se for detectado padrão espaçado
    const words = clean.trim().split(/\s+/);
    const singleLetterWords = words.filter(w => w.length === 1 && /[a-zA-Z]/.test(w));
    if (singleLetterWords.length > words.length * 0.35 && words.length > 15) {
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

function stripHtml(html) {
    if (!html) return "";
    // Remove tags script/style e seus conteúdos
    let clean = html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '');
    // Quebra tags de parágrafo/bloco em novas linhas
    clean = clean.replace(/<\/p>|<\/div>|<\/h[1-6]>/gi, ' \n');
    clean = clean.replace(/<br\s*\/?>/gi, ' ');
    // Remove as demais tags HTML
    clean = clean.replace(/<[^>]+>/g, '');
    // Decodifica entidades HTML comuns
    clean = clean.replace(/&nbsp;/g, ' ')
                 .replace(/&lt;/g, '<')
                 .replace(/&gt;/g, '>')
                 .replace(/&amp;/g, '&')
                 .replace(/&quot;/g, '"')
                 .replace(/&apos;/g, "'");
    return clean;
}

function stripRtf(rtf) {
    let clean = rtf;
    // Remove tabelas de fontes, cores, etc.
    clean = clean.replace(/\{\\\*\\themedata[\s\S]*?\}/g, '');
    clean = clean.replace(/\{\\\*\\stylesheet[\s\S]*?\}/g, '');
    clean = clean.replace(/\{\\\*\\fonttbl[\s\S]*?\}/g, '');
    clean = clean.replace(/\{\\\*\\colortbl[\s\S]*?\}/g, '');
    clean = clean.replace(/\{\\\*\\generator[\s\S]*?\}/g, '');
    clean = clean.replace(/\{\\\*\\[a-zA-Z0-9\-]+[\s\S]*?\}/g, '');
    // Remove palavras de controle RTF
    clean = clean.replace(/\\([a-zA-Z]{1,32})(-?\d{1,10})?[ ]?/g, ' ');
    // Traduz caracteres hexadecimais
    clean = clean.replace(/\\'[0-9a-fA-F]{2}/g, (m) => {
        let hex = m.substring(2);
        return String.fromCharCode(parseInt(hex, 16));
    });
    // Remove chaves de agrupamento
    clean = clean.replace(/[{}]/g, '');
    return clean.replace(/\s+/g, ' ').trim();
}

// --- SPECIFIC PARSERS ---

async function parsePdf(filePath) {
    const dataBuffer = fs.readFileSync(filePath);
    const pageTexts = [];
    const options = {
        pagerender: function(pageData) {
            return pageData.getTextContent()
            .then(function(textContent) {
                const text = textContent.items.map(item => item.str).join(' ');
                pageTexts.push({ page: pageData.pageIndex + 1, text: text });
                return text;
            });
        }
    };
    
    const pdfData = await pdfParse(dataBuffer, options);
    const totalPages = pdfData.numpages || pageTexts.length || 1;
    const pages = [];
    const sentences = [];
    const pageMap = [];
    
    pageTexts.sort((a, b) => a.page - b.page);
    
    if (pageTexts.length === 0) {
        const rawText = pdfData.text || "";
        const pageTextClean = cleanSpacedText(rawText);
        const pageSentences = splitIntoSentences(pageTextClean);
        const ocrRequired = pageTextClean.length < 50;
        
        pages.push({
            pageNum: 1,
            text: pageTextClean,
            sentences: pageSentences,
            ocrRequired: ocrRequired,
            ocrDone: false
        });
        
        pageSentences.forEach(s => {
            sentences.push(s);
            pageMap.push(1);
        });
    } else {
        for (let item of pageTexts) {
            const pageNum = item.page;
            const pageTextClean = cleanSpacedText(item.text);
            const pageSentences = splitIntoSentences(pageTextClean);
            const ocrRequired = pageTextClean.length < 50;
            
            pages.push({
                pageNum: pageNum,
                text: pageTextClean,
                sentences: pageSentences,
                ocrRequired: ocrRequired,
                ocrDone: false
            });
            
            pageSentences.forEach(s => {
                sentences.push(s);
                pageMap.push(pageNum);
            });
        }
    }
    
    return {
        totalPages,
        pages,
        sentences,
        pageMap
    };
}

function parseEpub(filePath) {
    const zip = new AdmZip(filePath);
    let containerXml = zip.readAsText("META-INF/container.xml");
    if (!containerXml) throw new Error("Arquivo EPUB inválido: container.xml não encontrado.");
    
    let opfPathMatch = containerXml.match(/full-path="([^"]+)"/);
    if (!opfPathMatch) throw new Error("Arquivo EPUB inválido: caminho OPF não encontrado.");
    let opfPath = opfPathMatch[1];
    
    let opfDir = path.dirname(opfPath);
    if (opfDir === '.') opfDir = '';
    
    let opfContent = zip.readAsText(opfPath);
    if (!opfContent) throw new Error("Arquivo EPUB inválido: OPF não pôde ser lido.");
    
    // Mapear manifest e spine
    let manifestMatches = opfContent.match(/<item\s+[^>]*href="([^"]+)"\s+[^>]*id="([^"]+)"[^>]*>/g) || 
                          opfContent.match(/<item\s+[^>]*id="([^"]+)"\s+[^>]*href="([^"]+)"[^>]*>/g);
    
    let manifest = {};
    if (manifestMatches) {
        manifestMatches.forEach(itemStr => {
            let hrefM = itemStr.match(/href="([^"]+)"/);
            let idM = itemStr.match(/id="([^"]+)"/);
            if (hrefM && idM) {
                manifest[idM[1]] = hrefM[1];
            }
        });
    }
    
    let spineMatches = opfContent.match(/<itemref\s+[^>]*idref="([^"]+)"[^>]*>/g);
    let fullText = "";
    
    if (spineMatches) {
        spineMatches.forEach(refStr => {
            let idrefM = refStr.match(/idref="([^"]+)"/);
            if (idrefM) {
                let idref = idrefM[1];
                let href = manifest[idref];
                if (href) {
                    let chapterPath = path.posix.join(opfDir, decodeURIComponent(href));
                    chapterPath = chapterPath.split('#')[0];
                    let fileEntry = zip.getEntry(chapterPath);
                    if (fileEntry) {
                        let htmlContent = zip.readAsText(fileEntry);
                        fullText += stripHtml(htmlContent) + "\n\n";
                    }
                }
            }
        });
    }
    return fullText;
}

function parseOdt(filePath) {
    const zip = new AdmZip(filePath);
    let contentXml = zip.readAsText("content.xml");
    if (!contentXml) throw new Error("Documento ODT inválido: content.xml não encontrado.");
    
    let pMatches = contentXml.match(/<text:p[^>]*>([\s\S]*?)<\/text:p>|<text:h[^>]*>([\s\S]*?)<\/text:h>/g);
    let text = "";
    if (pMatches) {
        pMatches.forEach(pStr => {
            let cleanP = pStr.replace(/<[^>]+>/g, '').trim();
            if (cleanP) text += cleanP + "\n";
        });
    }
    return text;
}

function parseFb2(filePath) {
    let fb2Content = fs.readFileSync(filePath, 'utf8');
    let matches = fb2Content.match(/<p[^>]*>([\s\S]*?)<\/p>|<title[^>]*>([\s\S]*?)<\/title>/g);
    let text = "";
    if (matches) {
        matches.forEach(str => {
            let clean = str.replace(/<[^>]+>/g, '').trim();
            if (clean) text += clean + "\n";
        });
    }
    return text;
}

async function parseMobi(filePath) {
    const mobiParser = await import("@lingo-reader/mobi-parser");
    const mobi = await mobiParser.initMobiFile(filePath);
    const spine = mobi.getSpine();
    let fullText = "";
    for (let entry of spine) {
        const chapter = mobi.loadChapter(entry.id);
        fullText += stripHtml(chapter) + "\n\n";
    }
    return fullText;
}

async function parseChm(filePath) {
    return new Promise((resolve) => {
        exec(`7z x "${filePath}" -o"${filePath}_extracted" -y`, (err) => {
            if (!err && fs.existsSync(`${filePath}_extracted`)) {
                let text = "";
                const readDir = (dir) => {
                    const files = fs.readdirSync(dir);
                    for (const file of files) {
                        const fullPath = path.join(dir, file);
                        if (fs.statSync(fullPath).isDirectory()) {
                            readDir(fullPath);
                        } else if (file.endsWith('.html') || file.endsWith('.htm')) {
                            const html = fs.readFileSync(fullPath, 'utf8');
                            text += stripHtml(html) + "\n\n";
                        }
                    }
                };
                try {
                    readDir(`${filePath}_extracted`);
                    fs.rmSync(`${filePath}_extracted`, { recursive: true, force: true });
                    if (text.trim().length > 0) {
                        resolve(text);
                        return;
                    }
                } catch (e) {
                    console.error("Erro ao ler CHM descompactado:", e);
                }
            }
            
            // Fallback por varredura binária de strings
            try {
                const buffer = fs.readFileSync(filePath);
                let textContent = "";
                let asciiRegex = /[\x20-\x7E\xA0-\xFF]{5,}/g;
                let matches;
                let bytesStr = buffer.toString('binary');
                while ((matches = asciiRegex.exec(bytesStr)) !== null) {
                    let clean = matches[0].trim();
                    if (clean.includes('<') && clean.includes('>')) {
                        clean = stripHtml(clean);
                    }
                    if (clean && !clean.startsWith('ITSF') && !clean.startsWith('ITSP')) {
                        textContent += clean + " ";
                    }
                }
                resolve(textContent + "\n\n[Nota: Este arquivo CHM foi lido de forma simplificada por limitações de descompactação LZX nativa. Para melhor qualidade, converta-o para EPUB ou PDF.]");
            } catch (e) {
                resolve("Erro ao ler arquivo CHM. [Para melhor qualidade, converta-o para EPUB ou PDF.]");
            }
        });
    });
}

async function parseDjvu(filePath) {
    return new Promise((resolve) => {
        exec(`djvutxt "${filePath}"`, (err, stdout) => {
            if (!err && stdout) {
                resolve(stdout);
            } else {
                resolve("Texto extraído indisponível. [Aviso: Para arquivos DJVU, certifique-se de ter o utilitário gratuito DjVuLibre instalado no sistema com a ferramenta 'djvutxt' acessível no PATH, ou converta o arquivo para PDF/EPUB.]");
            }
        });
    });
}

// --- MAIN CONTROLLER ---

async function parseDocument(filePath, originalName) {
    const ext = path.extname(originalName).toLowerCase();
    const fileSize = fs.statSync(filePath).size;
    let text = "";
    let pages = [];
    let sentences = [];
    let pageMap = [];
    
    // Tratamento de PDF
    if (ext === '.pdf') {
        const result = await parsePdf(filePath);
        return {
            id: null, // Será gerado no server.js
            fileName: originalName,
            fileSize: fileSize,
            totalPages: result.totalPages,
            lastReadIndex: 0,
            lastReadDate: new Date().toISOString(),
            pages: result.pages,
            sentences: result.sentences,
            pageMap: result.pageMap
        };
    }
    
    // Outros formatos
    if (ext === '.txt') {
        text = fs.readFileSync(filePath, 'utf8');
        // Fallback para ISO-8859-1 se for detectada quebra de codificação
        if (text.includes('')) {
            text = fs.readFileSync(filePath, 'latin1');
        }
    } else if (ext === '.docx' || ext === '.doc') {
        const extractor = new WordExtractor();
        const doc = await extractor.extract(filePath);
        text = doc.getBody();
    } else if (ext === '.rtf') {
        const rtfContent = fs.readFileSync(filePath, 'utf8');
        text = stripRtf(rtfContent);
    } else if (ext === '.odt') {
        text = parseOdt(filePath);
    } else if (ext === '.fb2') {
        text = parseFb2(filePath);
    } else if (ext === '.epub') {
        text = parseEpub(filePath);
    } else if (ext === '.mobi' || ext === '.azw3') {
        text = await parseMobi(filePath);
    } else if (ext === '.chm') {
        text = await parseChm(filePath);
    } else if (ext === '.djvu') {
        text = await parseDjvu(filePath);
    } else {
        throw new Error("Formato de arquivo não suportado: " + ext);
    }
    
    if (!text || text.trim() === '') {
        text = "Este documento não possui texto extraível.";
    }
    
    // Paginação virtual: ~2500 caracteres por página baseada em parágrafos
    const virtualPageSize = 2500;
    const paragraphs = text.split(/\r?\n/);
    let currentPageText = "";
    let pageNum = 1;
    
    for (let p of paragraphs) {
        p = p.trim();
        if (!p) continue;
        
        if (currentPageText.length + p.length > virtualPageSize && currentPageText.length > 0) {
            const cleanText = cleanSpacedText(currentPageText);
            const pageSentences = splitIntoSentences(cleanText);
            pages.push({
                pageNum: pageNum,
                text: cleanText,
                sentences: pageSentences,
                ocrRequired: false,
                ocrDone: false
            });
            pageSentences.forEach(s => {
                sentences.push(s);
                pageMap.push(pageNum);
            });
            pageNum++;
            currentPageText = p;
        } else {
            currentPageText += (currentPageText ? "\n" : "") + p;
        }
    }
    
    if (currentPageText.trim().length > 0) {
        const cleanText = cleanSpacedText(currentPageText);
        const pageSentences = splitIntoSentences(cleanText);
        pages.push({
            pageNum: pageNum,
            text: cleanText,
            sentences: pageSentences,
            ocrRequired: false,
            ocrDone: false
        });
        pageSentences.forEach(s => {
            sentences.push(s);
            pageMap.push(pageNum);
        });
    }
    
    return {
        id: null,
        fileName: originalName,
        fileSize: fileSize,
        totalPages: pages.length || 1,
        lastReadIndex: 0,
        lastReadDate: new Date().toISOString(),
        pages: pages,
        sentences: sentences,
        pageMap: pageMap
    };
}

module.exports = {
    parseDocument
};
