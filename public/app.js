// Inicializar o worker do PDF.js
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// Interceptar erros globais de rede (servidor offline)
const originalFetch = window.fetch;
window.fetch = async function(...args) {
    try {
        return await originalFetch(...args);
    } catch (error) {
        const url = args[0];
        if (error instanceof TypeError && typeof url === 'string' && url.includes('/api/')) {
            const connErrorMsg = "Erro de conexão: O servidor não está respondendo. Verifique se o Iniciar.bat está rodando.";
            if (window.app && typeof window.app.showToast === 'function') {
                window.app.showToast(connErrorMsg, "danger");
            } else {
                console.error(connErrorMsg);
                showGlobalConnectionErrorBanner();
            }
        }
        throw error;
    }
};

function showGlobalConnectionErrorBanner() {
    if (document.getElementById('api-connection-error-banner')) return;
    const banner = document.createElement('div');
    banner.id = 'api-connection-error-banner';
    banner.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; background-color: #ff4d4d; color: white; text-align: center; padding: 12px; font-size: 14px; font-weight: bold; z-index: 100000; box-shadow: 0 2px 10px rgba(0,0,0,0.3);';
    banner.innerHTML = '⚠️ Erro de conexão: O servidor está offline. Certifique-se de iniciar o aplicativo pelo arquivo <strong>Iniciar.bat</strong>.';
    document.body.appendChild(banner);
}

class App {
    constructor() {
        this.state = {
            currentDoc: null,
            isPlaying: false,
            currentIndex: 0,
            sentences: [],
            pageMap: [],
            
            // Configurações de TTS
            voiceIndex: 0,
            rate: 1.0,
            pitch: 1.0,
            volume: 1.0,
            autoscroll: true,
            
            // Timers
            sleepTimerId: null,
            sleepTimerIntervalId: null,
            sleepMinutesLeft: 0,
            ttsIntervalId: null, // Para evitar o bug de parada do TTS
            
            // Sincronização do PDF
            pdfDoc: null,
            pdfPageNum: 1,
            pdfZoom: 1.2,
            
            // Controle de abas
            activeTab: 'focus', // 'focus' | 'pdf'
            activePanelTab: 'bookmarks', // 'bookmarks' | 'notes' | 'outline'
            
            // Metadados carregados
            bookmarks: [],
            annotations: [],
            settings: {},
            
            // Vozes
            voices: [],

            // Ajustes de Aparência e Leitura
            fontFamily: "'Inter', sans-serif",
            fontSize: 20,
            fontWeight: "400",
            lineHeight: 1.8,
            textAlign: "justify",
            pageMargin: "normal",
            pageMode: "scroll",
            themeMode: "dark"
        };

        // Cache de elementos do DOM
        this.dom = {
            // Views
            home: document.getElementById('view-dashboard'),
            reader: document.getElementById('view-reader'),
            dropZone: document.getElementById('dropZone'),
            fileInput: document.getElementById('fileInput'),
            recentList: document.getElementById('dashLibraryGrid'),
            textDisplay: document.getElementById('textDisplay'),
            textDisplayContainer: document.getElementById('textDisplayContainer'),
            playBtn: document.getElementById('playBtn'),
            progressBar: document.getElementById('progressBar'),
            progressFill: document.getElementById('progressFill'),
            timeElapsed: document.getElementById('time-elapsed'),
            timeRemaining: document.getElementById('time-remaining'),
            currentSentenceNum: document.getElementById('current-sentence-num'),
            totalSentencesNum: document.getElementById('total-sentences-num'),
            currentPageBadge: document.getElementById('current-page-badge'),
            volumeSlider: document.getElementById('volumeSlider'),
            volumeIcon: document.getElementById('volume-icon'),
            settingsDrawer: document.getElementById('settingsDrawer'),
            voiceSelect: document.getElementById('voiceSelect'),
            rateSelect: document.getElementById('rateSelect'),
            rateVal: document.getElementById('rateVal'),
            pitchSelect: document.getElementById('pitchSelect'),
            pitchVal: document.getElementById('pitchVal'),
            sleepTimer: document.getElementById('sleepTimer'),
            sleepCountdown: document.getElementById('sleepCountdown'),
            autoscrollToggle: document.getElementById('autoscrollToggle'),
            sidePanel: document.getElementById('sidePanel'),
            panelContent: document.getElementById('panelContent'),
            selectionPopover: document.getElementById('selectionPopover'),
            removeHighlightBtn: document.getElementById('removeHighlightBtn'),
            noteModal: document.getElementById('noteModal'),
            noteText: document.getElementById('noteText'),
            modalSentencePreview: document.getElementById('modalSentencePreview'),
            shortcutsModal: document.getElementById('shortcutsModal'),
            dictModal: document.getElementById('dictModal'),
            dictWord: document.getElementById('dictWord'),
            dictLoading: document.getElementById('dictLoading'),
            dictResult: document.getElementById('dictResult'),
            loading: document.getElementById('loadingOverlay'),
            loadingText: document.getElementById('loadingText'),
            loadingProgressContainer: document.getElementById('loadingProgressBarContainer'),
            loadingProgressFill: document.getElementById('loadingProgressFill'),
            loadingPercent: document.getElementById('loadingPercent'),
            ocrBadge: document.getElementById('ocrBadge'),
            loadingSubtext: document.getElementById('loadingSubtext'),
            pdfCanvas: document.getElementById('pdfCanvas'),
            pdfCanvasWrapper: document.getElementById('pdfCanvasWrapper'),
            pdfCurrentPageSp: document.getElementById('pdf-current-page'),
            pdfTotalPagesSp: document.getElementById('pdf-total-pages'),
            pdfZoomLevelSp: document.getElementById('pdf-zoom-level'),
            pdfSyncStatus: document.getElementById('pdfSyncStatus')
        };

        this.synth = window.speechSynthesis;
        this.currentUtterance = null;
    }

    async init() {
        if (window.location.protocol === 'file:') {
            this.showFileProtocolWarning();
            return;
        }

        await this._runSplashScreen();
        this.setupEventListeners();
        this.setupKeyboardShortcuts();
        await this.loadSettings();
        await this.loadRecentFiles();
        this.initTTSVoices();
        // Mostrar o dashboard como view inicial
        this.showView('dashboard');
    }

    _runSplashScreen() {
        return new Promise(resolve => {
            const loader = document.getElementById('initialLoader');
            const fill = document.getElementById('loaderProgressFill');
            const container = document.getElementById('loaderProgressContainer');
            const loginForm = document.getElementById('loginFormContainer');
            const layout = document.getElementById('appLayout');

            if (!loader) { if (layout) layout.style.display = 'flex'; resolve(); return; }

            let pct = 0;
            const interval = setInterval(() => {
                pct += Math.random() * 15 + 5;
                if (pct >= 100) pct = 100;
                if (fill) fill.style.width = pct + '%';

                if (pct >= 100) {
                    clearInterval(interval);
                    setTimeout(() => {
                        // Esconde barra de progresso e mostra login
                        if (container) container.style.display = 'none';
                        if (loginForm) {
                            loginForm.style.display = 'flex';
                            // Salva o resolve para ser chamado após o login
                            this._splashResolve = resolve;
                        } else {
                            // Se não houver form de login, prossegue direto
                            this.transitionFromSplash(resolve);
                        }
                    }, 400);
                }
            }, 60);
        });
    }

    handleLogin() {
        // Simulação de login
        const email = document.getElementById('loginEmail').value;
        const pass = document.getElementById('loginPassword').value;

        if (email && pass) {
            this.showToast('Login realizado com sucesso!', 'success');
            if (this._splashResolve) {
                this.transitionFromSplash(this._splashResolve);
            }
        } else {
            this.showToast('Por favor, preencha todos os campos.', 'danger');
        }
    }

    transitionFromSplash(resolve) {
        const loader = document.getElementById('initialLoader');
        const layout = document.getElementById('appLayout');

        loader.classList.add('loaded');
        if (layout) layout.style.display = 'flex';

        setTimeout(() => {
            loader.style.display = 'none';
            if (resolve) resolve();
        }, 650);
    }

    showFileProtocolWarning() {
        const warningDiv = document.createElement('div');
        warningDiv.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(15, 17, 23, 0.95); color: #ffffff; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 30px; z-index: 1000000; font-family: "Inter", sans-serif;';
        warningDiv.innerHTML = `
            <div style="max-width: 600px; background: #1e2230; padding: 40px; border-radius: 16px; border: 1px solid rgba(255,255,255,0.08); box-shadow: 0 20px 50px rgba(0,0,0,0.5);">
                <div style="font-size: 4rem; color: #c5a0fa; margin-bottom: 20px;"><i class="fa-solid fa-triangle-exclamation"></i></div>
                <h2 style="font-size: 1.8rem; font-weight: 700; margin-bottom: 15px; font-family: \'Outfit\';">Acesso Incorreto Detectado</h2>
                <p style="color: #a0a5b5; font-size: 1.05rem; line-height: 1.6; margin-bottom: 25px;">
                    Você abriu o arquivo HTML diretamente no navegador. Para o leitor funcionar corretamente, você precisa rodar o servidor backend.
                </p>
                <div style="background: rgba(197,160,250,0.08); border: 1px dashed rgba(197,160,250,0.3); padding: 20px; border-radius: 10px; text-align: left; margin-bottom: 30px;">
                    <strong style="color: #c5a0fa; display: block; margin-bottom: 8px;">Como iniciar corretamente:</strong>
                    <ol style="margin-left: 20px; color: #d0d3db; line-height: 1.6;">
                        <li>Vá até a pasta do projeto no seu computador.</li>
                        <li>Dê um duplo clique no arquivo <strong>Iniciar.bat</strong>.</li>
                        <li>O navegador abrirá automaticamente em <a href="http://localhost:3000" style="color: #c5a0fa; text-decoration: underline; font-weight: 600;">http://localhost:3000</a>.</li>
                    </ol>
                </div>
                <span style="color: #626875; font-size: 0.85rem;">PDF Voice Reader Pro v2</span>
            </div>
        `;
        document.body.appendChild(warningDiv);
    }

    // --- CONFIGURAÇÃO DE VOZES ---
    initTTSVoices() {
        const loadVoices = () => {
            let list = this.synth.getVoices();
            if (list.length > 0) {
                // Filtra vozes em Português e Inglês
                this.state.voices = list.filter(v => v.lang.startsWith('pt') || v.lang.startsWith('en'));
                // Ordena priorizando Português
                this.state.voices.sort((a, b) => {
                    const aPt = a.lang.startsWith('pt');
                    const bPt = b.lang.startsWith('pt');
                    if (aPt && !bPt) return -1;
                    if (!aPt && bPt) return 1;
                    return a.name.localeCompare(b.name);
                });
                this.populateVoiceSelect();
            }
        };

        loadVoices();
        if (speechSynthesis.onvoiceschanged !== undefined) {
            speechSynthesis.onvoiceschanged = loadVoices;
        }
    }

    populateVoiceSelect() {
        this.dom.voiceSelect.innerHTML = '';
        
        // Agrupa vozes por idioma
        const groups = {};
        this.state.voices.forEach((voice, index) => {
            const langName = voice.lang.startsWith('pt') ? 'Português' : 'Inglês';
            if (!groups[langName]) groups[langName] = [];
            groups[langName].push({ voice, index });
        });
        
        Object.keys(groups).forEach(lang => {
            const optgroup = document.createElement('optgroup');
            optgroup.label = lang;
            groups[lang].forEach(({ voice, index }) => {
                const option = document.createElement('option');
                option.value = index;
                const displayName = voice.name.includes('Natural') || voice.name.includes('Online') ? `✨ ${voice.name}` : voice.name;
                option.text = `${displayName} (${voice.lang})`;
                if (index === this.state.voiceIndex) {
                    option.selected = true;
                }
                optgroup.appendChild(option);
            });
            this.dom.voiceSelect.appendChild(optgroup);
        });

        // Alerta de compatibilidade com o Microsoft Edge para vozes realistas
        const isEdge = window.navigator.userAgent.includes("Edg");
        const edgeAlert = document.getElementById('edgeAlert');
        if (edgeAlert) {
            edgeAlert.style.display = isEdge ? 'none' : 'flex';
        }
    }

    // --- EVENT LISTENERS ---
    setupEventListeners() {
        const bindDrop = (el) => {
            if (!el) return;
            ['dragenter', 'dragover'].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); el.classList.add('dragover'); }, false));
            ['dragleave', 'drop'].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); el.classList.remove('dragover'); }, false));
            el.addEventListener('drop', e => {
                const files = e.dataTransfer.files;
                if (files.length > 0) {
                    const ext = files[0].name.substring(files[0].name.lastIndexOf('.')).toLowerCase();
                    const allowed = ['.pdf','.epub','.doc','.docx','.rtf','.mobi','.azw3','.fb2','.odt','.txt','.chm','.djvu'];
                    if (allowed.includes(ext)) this.uploadFile(files[0]);
                    else this.showToast('Formato não suportado.', 'danger');
                }
            });
        };
        bindDrop(this.dom.dropZone);
        document.addEventListener('selectionchange', () => this.handleTextSelection());
        this.dom.selectionPopover.addEventListener('mousedown', e => e.stopPropagation());
    }

    setupKeyboardShortcuts() {
        window.addEventListener('keydown', (e) => {
            // Se o usuário estiver escrevendo em um input/textarea, não ativa atalhos
            if (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA') {
                return;
            }

            if (!this.state.currentDoc) return;

            switch (e.code) {
                case 'Space':
                    e.preventDefault();
                    this.togglePlay();
                    break;
                case 'ArrowLeft':
                    e.preventDefault();
                    this.skip(-1);
                    break;
                case 'ArrowRight':
                    e.preventDefault();
                    this.skip(1);
                    break;
                case 'ArrowUp':
                    e.preventDefault();
                    const newVolUp = Math.min(1.0, this.state.volume + 0.1);
                    this.dom.volumeSlider.value = newVolUp;
                    this.changeVolume(newVolUp);
                    this.showToast(`Volume: ${Math.round(newVolUp * 100)}%`);
                    break;
                case 'ArrowDown':
                    e.preventDefault();
                    const newVolDown = Math.max(0.0, this.state.volume - 0.1);
                    this.dom.volumeSlider.value = newVolDown;
                    this.changeVolume(newVolDown);
                    this.showToast(`Volume: ${Math.round(newVolDown * 100)}%`);
                    break;
                case 'Escape':
                    e.preventDefault();
                    this.closeAllModals();
                    break;
                case 'KeyQ':
                    if (e.ctrlKey) {
                        e.preventDefault();
                        this.stop();
                        this.showToast('Leitura interrompida.');
                    }
                    break;
            }
        });
    }

    // --- CONFIGURAÇÕES DE USUÁRIO (API) ---
    async loadSettings() {
        try {
            const res = await fetch('/api/settings');
            const data = await res.json();
            this.state.settings = data;
            
            this.state.voiceIndex = parseInt(data.voiceIndex || 0);
            this.state.rate = parseFloat(data.rate || 1.0);
            this.state.pitch = parseFloat(data.pitch || 1.0);
            this.state.volume = parseFloat(data.volume || 1.0);
            this.state.autoscroll = data.autoscroll !== undefined ? data.autoscroll : true;

            // Carrega ajustes de aparência
            this.state.fontFamily = data.fontFamily || "'Inter', sans-serif";
            this.state.fontSize = parseInt(data.fontSize || 20);
            this.state.fontWeight = data.fontWeight || "400";
            this.state.lineHeight = parseFloat(data.lineHeight || 1.8);
            this.state.textAlign = data.textAlign || "justify";
            this.state.pageMargin = data.pageMargin || "normal";
            this.state.pageMode = data.pageMode || "scroll";
            this.state.themeMode = data.themeMode || "dark";

            // Atualizar elementos da UI
            this.dom.rateSelect.value = this.state.rate;
            this.dom.rateVal.innerText = `${this.state.rate.toFixed(1)}x`;
            this.dom.pitchSelect.value = this.state.pitch;
            this.dom.pitchVal.innerText = this.state.pitch.toFixed(1);
            this.dom.volumeSlider.value = this.state.volume;
            this.dom.autoscrollToggle.checked = this.state.autoscroll;
            this.updateVolumeIcon();

            // Atualiza UI de aparência
            document.getElementById('fontFamilySelect').value = this.state.fontFamily;
            document.getElementById('fontSizeSelect').value = this.state.fontSize;
            document.getElementById('fontSizeVal').innerText = `${this.state.fontSize}px`;
            document.getElementById('fontWeightSelect').value = this.state.fontWeight;
            document.getElementById('lineHeightSelect').value = this.state.lineHeight;
            document.getElementById('lineHeightVal').innerText = this.state.lineHeight.toFixed(1);
            document.getElementById('textAlignSelect').value = this.state.textAlign;
            document.getElementById('pageMarginSelect').value = this.state.pageMargin;
            document.getElementById('pageModeSelect').value = this.state.pageMode;
            
            // Sincroniza pickers de tema
            document.querySelectorAll('.theme-dot').forEach(el => el.classList.remove('active'));
            const activeDot = document.querySelector(`.theme-dot-${this.state.themeMode}`);
            if (activeDot) activeDot.classList.add('active');

            this.applyReadingAppearance();
            this.applyThemeClass();
        } catch (e) {
            console.error('Erro ao ler configuracoes do backend:', e);
        }
    }

    async saveSettings(updated) {
        try {
            this.state.settings = { ...this.state.settings, ...updated };
            await fetch('/api/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(this.state.settings)
            });
        } catch (e) {
            console.error('Erro ao salvar configuracoes:', e);
        }
    }

    // --- CARREGAMENTO DE ARQUIVOS (API/Upload) ---
    handleFileSelect(input) {
        const file = input.files[0];
        if (!file) return;
        this.uploadFile(file);
    }

    uploadFile(file) {
        this.showLoading(true, "Enviando documento...");
        this.dom.loadingProgressContainer.style.display = 'block';
        this.dom.loadingPercent.innerText = '0%';
        this.dom.loadingProgressFill.style.width = '0%';

        const formData = new FormData();
        formData.append('pdf', file);

        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/upload', true);

        // Upload progress handler
        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
                const percent = Math.round((e.loaded / e.total) * 100);
                this.dom.loadingProgressFill.style.width = `${percent}%`;
                this.dom.loadingPercent.innerText = `${percent}%`;
                if (percent === 100) {
                    this.dom.loadingText.innerText = "Analisando estrutura do documento no servidor...";
                }
            }
        };

        xhr.onload = async () => {
            if (xhr.status === 200) {
                const doc = JSON.parse(xhr.responseText);
                
                // Verifica se o documento requer OCR em alguma página
                const scannedPages = doc.pages.filter(p => p.ocrRequired);
                if (scannedPages.length > 0) {
                    this.dom.ocrBadge.style.display = 'inline-flex';
                    this.dom.loadingText.innerText = "Detectadas paginas escaneadas. Executando OCR...";
                    await this.runOcrOnDocument(doc, scannedPages);
                } else {
                    this.showToast('Documento processado com sucesso!', 'success');
                    this.loadDocument(doc.id);
                }
            } else {
                this.showToast('Erro ao enviar ou processar o documento.', 'danger');
                this.showLoading(false);
            }
        };

        xhr.onerror = () => {
            this.showToast('Erro de conexao no upload.', 'danger');
            this.showLoading(false);
        };

        xhr.send(formData);
    }

    // Fluxo de OCR local híbrido
    async runOcrOnDocument(doc, scannedPages) {
        try {
            // Carregar o PDF original no cliente usando PDF.js para gerar imagens das páginas
            const pdfUrl = `/api/documents/${doc.id}/pdf`;
            const loadingTask = pdfjsLib.getDocument(pdfUrl);
            const pdf = await loadingTask.promise;
            
            // Inicializar o worker do Tesseract
            const worker = await Tesseract.createWorker('por+eng', 1, {
                workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/worker.min.js',
                corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5/dist/tesseract-core.wasm.js',
                logger: m => {
                    if (m.status === 'recognizing') {
                        const progressPercent = Math.round(m.progress * 100);
                        this.dom.loadingPercent.innerText = `${progressPercent}%`;
                        this.dom.loadingProgressFill.style.width = `${progressPercent}%`;
                    }
                }
            });

            for (let i = 0; i < scannedPages.length; i++) {
                const pageMeta = scannedPages[i];
                const pageNum = pageMeta.pageNum;
                
                this.dom.loadingText.innerText = `Processando OCR: Pagina ${pageNum} de ${doc.totalPages}...`;
                this.dom.loadingPercent.innerText = '0%';
                this.dom.loadingProgressFill.style.width = '0%';

                const page = await pdf.getPage(pageNum);
                
                // Renderiza a página no canvas em escala 2.0x (alta resolução necessária para OCR)
                const viewport = page.getViewport({ scale: 2.0 });
                const canvas = document.createElement('canvas');
                const context = canvas.getContext('2d');
                canvas.height = viewport.height;
                canvas.width = viewport.width;

                await page.render({ canvasContext: context, viewport: viewport }).promise;

                // Executa o Tesseract no Canvas
                const { data: { text } } = await worker.recognize(canvas);
                
                // Envia o texto extraído de volta ao backend
                const res = await fetch(`/api/documents/${doc.id}/pages/${pageNum}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text })
                });
                
                if (!res.ok) {
                    console.error(`Erro ao salvar OCR da pagina ${pageNum}`);
                }
            }

            await worker.terminate();
            this.showToast('OCR concluído em todas as páginas!', 'success');
            this.loadDocument(doc.id);

        } catch (error) {
            console.error('Erro critico na execucao do OCR local:', error);
            this.showToast('Erro ao realizar OCR nas paginas.', 'danger');
            this.showLoading(false);
        }
    }

    // --- CARREGAR DOCUMENTO E EXIBIR ---
    async loadDocument(id) {
        this.showLoading(true, "Carregando texto...");
        this.stop();
        
        try {
            // Obter detalhes completos do documento do backend
            const res = await fetch(`/api/documents/${id}`);
            if (!res.ok) throw new Error("Documento nao encontrado no servidor.");
            
            const doc = await res.json();
            this.state.currentDoc = doc;
            this.state.sentences = doc.sentences;
            this.state.pageMap = doc.pageMap;
            this.state.currentIndex = doc.lastReadIndex || 0;
            this.state.pdfPageNum = this.state.pageMap[this.state.currentIndex] || 1;

            // Nome e Metadados no Header do App
            const readerTitle = document.getElementById('readerDocTitle');
            const sheetTitle = document.getElementById('sheetDocTitle');
            if (readerTitle) readerTitle.innerText = doc.fileName;
            if (sheetTitle) sheetTitle.innerText = doc.fileName;
            
            // Buscar anotações e marcadores do DB
            await this.loadBookmarks();
            await this.loadAnnotations();

            // Renderizar Texto Refluxado
            this.renderText();
            this.updatePlaybackProgressBar();
            
            // Inicializar PDF original em background
            await this.initPdfViewer();

            // Sincronizar views e trocar de tela
            this.goReader();
            this.showLoading(false);
            
            if (this.state.currentIndex > 0) {
                this.showToast(`Retornando da frase ${this.state.currentIndex + 1}`);
            }

        } catch (error) {
            console.error(error);
            this.showToast("Erro ao abrir documento.", "danger");
            this.showLoading(false);
        }
    }

    async loadRecentFiles() {
        try {
            const res = await fetch('/api/documents');
            const docs = await res.json();
            this._updateDailyWidget(docs);
            this._renderReaderLibList(docs);
            this._renderContinueCard(docs);
            const emptyHtml = `<div class="no-files-card" style="grid-column:1/-1;"><i class="fa-regular fa-folder-open"></i><p>Nenhum documento.</p><span>Carregue um arquivo para começar.</span></div>`;
            const cardsHtml = docs && docs.length > 0 ? docs.map(d => this._buildBookCardHtml(d)).join('') : emptyHtml;
            const dashGrid = document.getElementById('dashLibraryGrid');
            const libGrid = document.getElementById('libGrid');
            if (dashGrid) dashGrid.innerHTML = cardsHtml;
            if (libGrid) libGrid.innerHTML = cardsHtml;
        } catch (e) {
            console.error('Erro ao listar arquivos recentes:', e);
        }
    }

    _buildBookCardHtml(doc) {
        const palettes = ['linear-gradient(135deg,#2E5BFF,#1B2F4D)','linear-gradient(135deg,#6366F1,#1B2F4D)','linear-gradient(135deg,#00B488,#1B2F4D)','linear-gradient(135deg,#A855F7,#1B2F4D)','linear-gradient(135deg,#F59E0B,#1B2F4D)'];
        const ci = doc.fileName.charCodeAt(0) % palettes.length;
        const ext = doc.fileName.split('.').pop().toUpperCase();
        const prog = doc.lastReadIndex && doc.totalSentences ? Math.round((doc.lastReadIndex / doc.totalSentences) * 100) : 0;
        const date = doc.lastReadDate ? new Date(doc.lastReadDate).toLocaleDateString('pt-BR') : 'Nunca';
        const name = doc.fileName.replace(/\.[^/.]+$/, '');
        const escapedId = this.escapeHTML(doc.id);
        const escapedName = this.escapeHTML(name);
        const escapedFileName = this.escapeHTML(doc.fileName);
        const escapedExt = this.escapeHTML(ext);

        return `<div class="book-card-premium">
            <div class="book-cover-premium" style="background:${palettes[ci]};">
                <span class="cover-badge">${escapedExt}</span>
                <span class="cover-title">${escapedName}</span>
                <span class="cover-format-badge">${escapedExt}</span>
            </div>
            <div class="cover-hover-overlay">
                <button class="btn-overlay-play" onclick="app.loadDocument('${escapedId}')"><i class="fa-solid fa-play"></i></button>
                <button class="btn-overlay-delete" onclick="app.deleteDocument('${escapedId}',event)"><i class="fa-solid fa-trash-can"></i></button>
            </div>
            <div class="book-details-area">
                <h4 title="${escapedFileName}">${escapedName}</h4>
                <p>${date} · ${doc.totalPages||'?'} págs</p>
                <div class="book-card-progress">
                    <div class="book-card-progress-bar"><div class="book-card-progress-fill" style="width:${prog}%"></div></div>
                    <span>${prog}%</span>
                </div>
            </div>
        </div>`;
    }

    _renderContinueCard(docs) {
        const card = document.getElementById('continueReadingCard');
        if (!card) return;
        if (!docs || docs.length === 0) return;
        const doc = docs[0];
        const palettes = ['linear-gradient(135deg,#2E5BFF,#1B2F4D)','linear-gradient(135deg,#6366F1,#1B2F4D)','linear-gradient(135deg,#00B488,#1B2F4D)'];
        const ci = doc.fileName.charCodeAt(0) % palettes.length;
        const ext = doc.fileName.split('.').pop().toUpperCase();
        const prog = doc.lastReadIndex && doc.totalSentences ? Math.round((doc.lastReadIndex / doc.totalSentences) * 100) : 0;
        const date = doc.lastReadDate ? new Date(doc.lastReadDate).toLocaleDateString('pt-BR') : 'N/A';
        const name = doc.fileName.replace(/\.[^/.]+$/, '');
        const escapedId = this.escapeHTML(doc.id);
        const escapedName = this.escapeHTML(name);
        const escapedExt = this.escapeHTML(ext);

        card.innerHTML = `
            <div class="book-cover-premium" style="background:${palettes[ci]};">
                <span class="cover-badge">${escapedExt}</span>
                <span class="cover-title">${escapedName}</span>
            </div>
            <div class="continue-info">
                <span class="tag-hero">Continue de onde parou</span>
                <h3>${escapedName}</h3>
                <p class="pages-read">${doc.totalPages||'?'} páginas &middot; ${date}</p>
                <div class="continue-progress-row">
                    <div class="continue-progress-bar"><div class="continue-progress-fill" style="width:${prog}%"></div></div>
                    <span>${prog}%</span>
                </div>
                <div class="continue-btn-group">
                    <button class="btn-play-hero" onclick="app.loadDocument('${escapedId}')"><i class="fa-solid fa-play"></i> Continuar</button>
                    <button class="btn-icon-hero" onclick="app.deleteDocument('${escapedId}',event)" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
                </div>
            </div>`;
    }

    _renderReaderLibList(docs) {
        const list = document.getElementById('readerLibList');
        if (!list) return;
        if (!docs || docs.length === 0) { list.innerHTML = '<p style="color:#8A9FB4;font-size:0.8rem;padding:10px;">Nenhum documento.</p>'; return; }
        list.innerHTML = docs.map(doc => {
            const active = this.state.currentDoc && this.state.currentDoc.id === doc.id;
            const name = doc.fileName.replace(/\.[^/.]+$/, '');
            const escapedId = this.escapeHTML(doc.id);
            const escapedName = this.escapeHTML(name);
            const escapedFileName = this.escapeHTML(doc.fileName);
            const ext = doc.fileName.split('.').pop().toUpperCase();
            return `<div class="list-book-item ${active ? 'active' : ''}" onclick="app.loadDocument('${escapedId}')">
                <div class="list-book-icon"><i class="${this.getFileIconClass(doc.fileName)}"></i></div>
                <div class="list-book-info"><h4 title="${escapedFileName}">${escapedName}</h4><span>${this.escapeHTML(ext)} · ${doc.totalPages||'?'} págs</span></div>
            </div>`;
        }).join('');
    }

    _updateDailyWidget(docs) {
        const circle = document.getElementById('dailyRingCircle');
        const value = document.getElementById('dailyProgressValue');
        const pagesEl = document.getElementById('dailyPagesRead');
        const streakEl = document.getElementById('dailyStreak');

        const total = docs ? docs.length : 0;

        // Simulação de cálculo de estatísticas baseada nos dados reais
        let totalSentences = 0;
        let finishedDocs = 0;
        let totalBookmarks = 0;

        docs.forEach(d => {
            totalSentences += (d.lastReadIndex || 0);
            if (d.lastReadIndex && d.totalSentences && d.lastReadIndex >= d.totalSentences - 1) {
                finishedDocs++;
            }
        });

        // Atualiza Widgets da Sidebar
        const goal = 30; // meta de 30 min (simulado)
        const currentMin = Math.round(totalSentences / 150); // 150 palavras por min, aprox 1 min por 150 frases
        const pct = Math.min(Math.round((currentMin / goal) * 100), 100);
        const circ = 188.5;

        if (circle) circle.style.strokeDashoffset = circ - (pct / 100) * circ;
        if (value) value.innerText = pct + '%';
        if (pagesEl) pagesEl.innerText = `${currentMin} / ${goal} min lidos hoje`;
        if (streakEl) streakEl.innerText = `🔥 1 dia seguido`; // Simulado

        // Atualiza View de Estatísticas
        const elTotalDocs = document.getElementById('statTotalDocs');
        const elTotalSentences = document.getElementById('statTotalSentences');
        const elTotalTime = document.getElementById('statTotalTime');
        const elStreak = document.getElementById('statDailyStreak');
        const elFinished = document.getElementById('statFinishedDocs');

        if (elTotalDocs) elTotalDocs.innerText = total;
        if (elTotalSentences) elTotalSentences.innerText = totalSentences;
        if (elFinished) elFinished.innerText = finishedDocs;
        if (elStreak) elStreak.innerText = "1 dia";
        if (elTotalTime) {
            const h = Math.floor(currentMin / 60);
            const m = currentMin % 60;
            elTotalTime.innerText = `${h}h ${m}m`;
        }

        // Busca total de marcadores de todos os docs
        this._updateTotalBookmarksStat(docs);
    }

    async _updateTotalBookmarksStat(docs) {
        let total = 0;
        for (const doc of docs) {
            try {
                const res = await fetch(`/api/documents/${doc.id}/bookmarks`);
                const bookmarks = await res.json();
                total += bookmarks.length;
            } catch (e) {}
        }
        const el = document.getElementById('statTotalBookmarks');
        if (el) el.innerText = total;
    }

    getFileIconClass(fileName) {
        if (!fileName) return 'fa-solid fa-file-import';
        const ext = fileName.split('.').pop().toLowerCase();
        switch(ext) {
            case 'pdf': return 'fa-solid fa-file-pdf';
            case 'epub': return 'fa-solid fa-book';
            case 'mobi':
            case 'azw3': return 'fa-solid fa-tablet-screen-button';
            case 'doc':
            case 'docx': return 'fa-solid fa-file-word';
            case 'txt': return 'fa-solid fa-file-lines';
            case 'odt': return 'fa-solid fa-file-invoice';
            case 'rtf': return 'fa-solid fa-file-signature';
            case 'fb2': return 'fa-solid fa-book-open';
            case 'chm': return 'fa-solid fa-file-zipper';
            case 'djvu': return 'fa-solid fa-book-journal-whills';
            default: return 'fa-solid fa-file-import';
        }
    }

    async deleteDocument(id, event) {
        if (event) event.stopPropagation();
        
        if (!confirm('Deseja excluir permanentemente este documento e todas as suas anotações?')) {
            return;
        }

        try {
            const res = await fetch(`/api/documents/${id}`, { method: 'DELETE' });
            if (res.ok) {
                this.showToast('Documento excluído.');
                await this.loadRecentFiles();
                if (this.state.currentDoc && this.state.currentDoc.id === id) {
                    this.goHome();
                }
            } else {
                this.showToast('Erro ao excluir documento.', 'danger');
            }
        } catch (e) {
            console.error(e);
            this.showToast('Erro de rede ao excluir.', 'danger');
        }
    }

    renderText() {
        this.dom.textDisplay.innerHTML = '';
        const fragment = document.createDocumentFragment();

        let sentencesToRender = [];
        if (this.state.pageMode === 'page') {
            this.state.sentences.forEach((sentence, index) => {
                if (this.state.pageMap[index] === this.state.pdfPageNum) {
                    sentencesToRender.push({ sentence, index });
                }
            });
        } else {
            this.state.sentences.forEach((sentence, index) => {
                sentencesToRender.push({ sentence, index });
            });
        }

        sentencesToRender.forEach(({ sentence, index }) => {
            const span = document.createElement('span');
            span.id = `sent-${index}`;
            span.className = 'text-segment';
            span.innerText = sentence + ' ';
            
            span.addEventListener('dblclick', () => {
                this.stop();
                this.state.currentIndex = index;
                this.updatePlaybackProgressBar();
                this.play();
            });

            fragment.appendChild(span);
        });

        this.dom.textDisplay.appendChild(fragment);
        this.highlightSentence(this.state.currentIndex);
        this.applyHighlightsAndNotesStyles();
    }

    // --- VOZ E CONTROLE DE REPRODUÇÃO (TTS) ---
    togglePlay() {
        if (this.state.isPlaying) {
            this.pause();
        } else {
            this.play();
        }
    }

    play() {
        if (!this.state.currentDoc || this.state.sentences.length === 0) return;
        
        if (this.synth.paused) {
            this.synth.resume();
            this.state.isPlaying = true;
            this.updatePlayIcon();
            this.startTtsBugPreventionInterval();
            return;
        }

        this.state.isPlaying = true;
        this.updatePlayIcon();
        this.speakCurrentSequence();
        this.startTtsBugPreventionInterval();
    }

    speakCurrentSequence() {
        if (this.state.currentIndex >= this.state.sentences.length) {
            this.stop();
            this.showToast("Fim do documento.");
            return;
        }

        const sentencePage = this.state.pageMap[this.state.currentIndex] || 1;
        // Se mudou de página em modo página por página, re-renderiza antes de falar
        if (this.state.pageMode === 'page' && sentencePage !== this.state.pdfPageNum) {
            this.state.pdfPageNum = sentencePage;
            this.renderText();
        }

        const textToRead = this.state.sentences[this.state.currentIndex];
        this.highlightSentence(this.state.currentIndex);
        this.highlightBookSentence(this.state.currentIndex);

        this.currentUtterance = new SpeechSynthesisUtterance(textToRead);
        
        if (this.state.voices[this.state.voiceIndex]) {
            this.currentUtterance.voice = this.state.voices[this.state.voiceIndex];
        }
        
        this.currentUtterance.rate = this.state.rate;
        this.currentUtterance.pitch = this.state.pitch;
        this.currentUtterance.volume = this.state.volume;

        this.currentUtterance.onend = () => {
            this.state.currentIndex++;
            this.saveProgress();
            if (this.state.isPlaying) {
                this.speakCurrentSequence();
            }
        };

        this.currentUtterance.onerror = (e) => {
            if (e.error !== 'interrupted') {
                console.error("Erro no SpeechSynthesisUtterance:", e);
                this.stop();
            }
        };

        this.synth.speak(this.currentUtterance);
        this.syncPdfViewToSentence(this.state.currentIndex);
    }

    pause() {
        this.synth.pause();
        this.state.isPlaying = false;
        this.updatePlayIcon();
        this.stopTtsBugPreventionInterval();
    }

    stop() {
        this.synth.cancel();
        this.state.isPlaying = false;
        this.updatePlayIcon();
        this.saveProgress();
        this.stopTtsBugPreventionInterval();
    }

    restart() {
        this.stop();
        this.state.currentIndex = 0;
        this.highlightSentence(0);
        this.updatePlaybackProgressBar();
        this.scrollToActiveSentence();
        this.play();
    }

    skip(sentencesAmount) {
        const wasPlaying = this.state.isPlaying;
        this.stop();
        
        let newIndex = this.state.currentIndex + sentencesAmount;
        if (newIndex < 0) newIndex = 0;
        if (newIndex >= this.state.sentences.length) newIndex = this.state.sentences.length - 1;
        
        this.state.currentIndex = newIndex;
        this.highlightSentence(newIndex);
        this.updatePlaybackProgressBar();
        this.scrollToActiveSentence();
        
        if (wasPlaying) {
            this.play();
        }
    }

    skipBack() { this.skip(-5); }
    skipForward() { this.skip(5); }

    seek(e) {
        const rect = this.dom.progressBar.getBoundingClientRect();
        const percent = (e.clientX - rect.left) / rect.width;
        const newIndex = Math.floor(percent * this.state.sentences.length);
        
        const wasPlaying = this.state.isPlaying;
        this.stop();
        
        this.state.currentIndex = Math.max(0, Math.min(newIndex, this.state.sentences.length - 1));
        this.highlightSentence(this.state.currentIndex);
        this.updatePlaybackProgressBar();
        this.scrollToActiveSentence();
        
        if (wasPlaying) {
            this.play();
        }
    }

    // --- EVITAR BUG DO TTS NO NAVEGADOR (PARADA APÓS 15 SEGUNDOS) ---
    startTtsBugPreventionInterval() {
        this.stopTtsBugPreventionInterval();
        
        // A cada 10 segundos, executa um pause/resume rápido para manter o motor ativo
        this.state.ttsIntervalId = setInterval(() => {
            if (this.state.isPlaying && this.synth.speaking) {
                this.synth.pause();
                this.synth.resume();
            }
        }, 10000);
    }

    stopTtsBugPreventionInterval() {
        if (this.state.ttsIntervalId) {
            clearInterval(this.state.ttsIntervalId);
            this.state.ttsIntervalId = null;
        }
    }

    resetAudioSystem() {
        this.synth.cancel();
        this.state.isPlaying = false;
        this.updatePlayIcon();
        this.stopTtsBugPreventionInterval();
        this.showToast("Sintetizador de voz reiniciado.");
    }

    // --- SINCRONIZAÇÃO E DESIGN DO READER ---
    highlightSentence(index) {
        const oldActive = document.querySelector('.text-segment.active');
        if (oldActive) oldActive.classList.remove('active');
        
        const activeEl = document.getElementById(`sent-${index}`);
        if (activeEl) {
            activeEl.classList.add('active');
            if (this.state.autoscroll) {
                this.scrollToActiveSentence();
            }
        }

        // Atualiza textos da UI
        this.dom.currentSentenceNum.innerText = index + 1;
        this.dom.totalSentencesNum.innerText = this.state.sentences.length;
        
        const currentPage = this.state.pageMap[index] || 1;
        this.dom.currentPageBadge.innerText = `Pág ${currentPage}`;
    }

    scrollToActiveSentence() {
        const activeEl = document.getElementById(`sent-${this.state.currentIndex}`);
        if (activeEl) {
            activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    updatePlayIcon() {
        this.dom.playBtn.innerHTML = this.state.isPlaying ? 
            '<i class="fa-solid fa-pause"></i>' : 
            '<i class="fa-solid fa-play"></i>';
    }

    updatePlaybackProgressBar() {
        if (this.state.sentences.length === 0) return;
        const progress = (this.state.currentIndex / this.state.sentences.length) * 100;
        this.dom.progressFill.style.width = `${progress}%`;

        // Calcular estimativa de tempo
        // Média de velocidade da fala: 150 palavras por minuto (WPM)
        // Escalado pelo rate (velocidade do áudio)
        let totalWordsRemaining = 0;
        for (let i = this.state.currentIndex; i < this.state.sentences.length; i++) {
            totalWordsRemaining += this.state.sentences[i].split(/\s+/).length;
        }
        
        let totalWordsRead = 0;
        for (let i = 0; i < this.state.currentIndex; i++) {
            totalWordsRead += this.state.sentences[i].split(/\s+/).length;
        }

        const effectiveWpm = 150 * this.state.rate;
        const minutesElapsed = totalWordsRead / effectiveWpm;
        const minutesRemaining = totalWordsRemaining / effectiveWpm;

        this.dom.timeElapsed.innerText = this.formatTime(minutesElapsed * 60);
        this.dom.timeRemaining.innerText = this.formatTime(minutesRemaining * 60);
    }

    formatTime(secondsTotal) {
        const minutes = Math.floor(secondsTotal / 60);
        const seconds = Math.floor(secondsTotal % 60);
        return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }

    async saveProgress() {
        this.updatePlaybackProgressBar();
        if (!this.state.currentDoc) return;
        
        try {
            await fetch(`/api/documents/${this.state.currentDoc.id}/progress`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ lastReadIndex: this.state.currentIndex })
            });
        } catch (e) {
            console.error('Erro ao salvar progresso no DB:', e);
        }
    }

    // --- CONTROLES DE CONFIGURAÇÃO DE VOZ ---
    changeVoice() {
        this.state.voiceIndex = parseInt(this.dom.voiceSelect.value);
        this.saveSettings({ voiceIndex: this.state.voiceIndex });
        if (this.state.isPlaying) {
            const wasPlaying = this.state.isPlaying;
            this.stop();
            if (wasPlaying) this.play();
        }
    }

    changeRate(val) {
        this.state.rate = parseFloat(val);
        if (this.dom.rateSelect) this.dom.rateSelect.value = this.state.rate;
        if (this.dom.rateVal) this.dom.rateVal.innerText = `${this.state.rate.toFixed(1)}x`;

        const readerRate = document.getElementById('readerRateSelect');
        if (readerRate) readerRate.value = this.state.rate;

        this.saveSettings({ rate: this.state.rate });
        if (this.state.isPlaying) {
            const wasPlaying = this.state.isPlaying;
            this.stop();
            if (wasPlaying) this.play();
        }
    }

    changePitch(val) {
        this.state.pitch = parseFloat(val);
        this.dom.pitchVal.innerText = this.state.pitch.toFixed(1);
        this.saveSettings({ pitch: this.state.pitch });
        if (this.state.isPlaying) {
            const wasPlaying = this.state.isPlaying;
            this.stop();
            if (wasPlaying) this.play();
        }
    }

    changeVolume(val) {
        this.state.volume = parseFloat(val);
        this.updateVolumeIcon();
        this.saveSettings({ volume: this.state.volume });
    }

    updateVolumeIcon() {
        const vol = this.state.volume;
        let iconClass = 'fa-solid fa-volume-xmark';
        if (vol > 0.7) iconClass = 'fa-solid fa-volume-high';
        else if (vol > 0.2) iconClass = 'fa-solid fa-volume-low';
        else if (vol > 0) iconClass = 'fa-solid fa-volume-off';
        this.dom.volumeIcon.className = iconClass;
    }

    toggleAutoscroll(checked) {
        this.state.autoscroll = checked;
        this.saveSettings({ autoscroll: checked });
        if (checked) {
            this.scrollToActiveSentence();
        }
    }

    setSleepTimer(minutesStr) {
        const minutes = parseInt(minutesStr);
        
        // Limpa timers anteriores
        if (this.state.sleepTimerId) clearTimeout(this.state.sleepTimerId);
        if (this.state.sleepTimerIntervalId) clearInterval(this.state.sleepTimerIntervalId);
        
        this.dom.sleepCountdown.style.display = 'none';

        if (minutes > 0) {
            this.state.sleepMinutesLeft = minutes;
            this.dom.sleepCountdown.innerText = `${minutes}:00`;
            this.dom.sleepCountdown.style.display = 'inline-block';
            this.showToast(`Timer ativado: desligará em ${minutes} minutos.`);

            // Timer de parada final
            this.state.sleepTimerId = setTimeout(() => {
                this.pause();
                this.showToast('Timer de suspensão atingido. Reprodução pausada.', 'info');
                this.dom.sleepTimer.value = "0";
                this.dom.sleepCountdown.style.display = 'none';
            }, minutes * 60 * 1000);

            // Intervalo de contagem regressiva visual
            let totalSeconds = minutes * 60;
            this.state.sleepTimerIntervalId = setInterval(() => {
                totalSeconds--;
                if (totalSeconds <= 0) {
                    clearInterval(this.state.sleepTimerIntervalId);
                    return;
                }
                const m = Math.floor(totalSeconds / 60);
                const s = totalSeconds % 60;
                this.dom.sleepCountdown.innerText = `${m}:${s.toString().padStart(2, '0')}`;
            }, 1000);
        }
    }

    toggleSettingsDrawer() {
        this.dom.settingsDrawer.classList.toggle('open');
    }

    // --- VISUALIZADOR DE PDF ORIGINAL ---
    async initPdfViewer() {
        if (!this.state.currentDoc) return;
        
        const canvas = this.dom.pdfCanvas;
        const bookView = document.getElementById('bookPageView');
        
        try {
            const pdfUrl = `/api/documents/${this.state.currentDoc.id}/pdf`;
            const isPdf = this.state.currentDoc.fileName.toLowerCase().endsWith('.pdf');
            
            if (isPdf) {
                canvas.style.display = 'block';
                if (bookView) bookView.style.display = 'none';
                const loadingTask = pdfjsLib.getDocument(pdfUrl);
                this.state.pdfDoc = await loadingTask.promise;
                this.dom.pdfTotalPagesSp.innerText = this.state.pdfDoc.numPages;
            } else {
                this.state.pdfDoc = null;
                canvas.style.display = 'none';
                this.dom.pdfTotalPagesSp.innerText = this.state.currentDoc.totalPages;
            }
            
            this.state.pdfPageNum = this.state.pageMap[this.state.currentIndex] || 1;
            this.dom.pdfCurrentPageSp.innerText = this.state.pdfPageNum;

            if (this.state.activeTab === 'pdf') {
                this.renderPdfPage(this.state.pdfPageNum);
            }
        } catch (e) {
            console.error('Erro ao carregar renderizador original:', e);
            this.state.pdfDoc = null;
            canvas.style.display = 'none';
            this.dom.pdfTotalPagesSp.innerText = this.state.currentDoc.totalPages;
            this.renderPdfPage(this.state.pdfPageNum);
        }
    }

    async renderPdfPage(pageNum) {
        const canvas = this.dom.pdfCanvas;
        const bookView = document.getElementById('bookPageView');
        
        if (!this.state.pdfDoc) {
            canvas.style.display = 'none';
            this.renderBookPageView(pageNum);
            this.state.pdfPageNum = pageNum;
            this.dom.pdfCurrentPageSp.innerText = pageNum;
            return;
        }
        
        canvas.style.display = 'block';
        if (bookView) bookView.style.display = 'none';
        
        try {
            this.dom.pdfSyncStatus.style.display = 'inline-block';
            const page = await this.state.pdfDoc.getPage(pageNum);
            
            const viewport = page.getViewport({ scale: this.state.pdfZoom });
            const context = canvas.getContext('2d');
            canvas.height = viewport.height;
            canvas.width = viewport.width;

            const renderContext = {
                canvasContext: context,
                viewport: viewport
            };
            
            await page.render(renderContext).promise;
            
            this.state.pdfPageNum = pageNum;
            this.dom.pdfCurrentPageSp.innerText = pageNum;
            this.dom.pdfSyncStatus.style.display = 'none';
        } catch (e) {
            console.error('Erro ao renderizar pagina PDF canvas:', e);
            this.dom.pdfSyncStatus.style.display = 'none';
        }
    }

    prevPdfPage() {
        if (this.state.pdfPageNum <= 1) return;
        this.renderPdfPage(this.state.pdfPageNum - 1);
    }

    nextPdfPage() {
        const totalPages = this.state.pdfDoc ? this.state.pdfDoc.numPages : (this.state.currentDoc ? this.state.currentDoc.totalPages : 1);
        if (this.state.pdfPageNum >= totalPages) return;
        this.renderPdfPage(this.state.pdfPageNum + 1);
    }

    zoomPdf(amount) {
        const newZoom = Math.max(0.6, Math.min(3.0, this.state.pdfZoom + amount));
        this.state.pdfZoom = newZoom;
        this.dom.pdfZoomLevelSp.innerText = `${Math.round(newZoom * 100)}%`;
        this.renderPdfPage(this.state.pdfPageNum);
    }

    syncPdfViewToSentence(sentenceIndex) {
        const sentencePage = this.state.pageMap[sentenceIndex] || 1;
        if (this.state.activeTab === 'pdf' && sentencePage !== this.state.pdfPageNum) {
            this.renderPdfPage(sentencePage);
        }
    }

    // --- CONTROLE DE ABAS ---
    switchTab(tab) {
        this.state.activeTab = tab;
        
        document.getElementById('tab-focus').classList.toggle('active', tab === 'focus');
        document.getElementById('tab-pdf').classList.toggle('active', tab === 'pdf');
        
        document.getElementById('workspace-focus').classList.toggle('active', tab === 'focus');
        document.getElementById('workspace-pdf').classList.toggle('active', tab === 'pdf');

        if (tab === 'pdf') {
            const sentencePage = this.state.pageMap[this.state.currentIndex] || 1;
            this.renderPdfPage(sentencePage);
        }
        
        if (tab === 'focus') {
            this.scrollToActiveSentence();
        }
    }

    // --- MARCADORES E ANOTAÇÕES (API) ---
    async loadBookmarks() {
        try {
            const res = await fetch(`/api/documents/${this.state.currentDoc.id}/bookmarks`);
            this.state.bookmarks = await res.json();
            this.renderSidebarContent();
        } catch (e) {
            console.error('Erro ao ler marcadores:', e);
        }
    }

    async addBookmark() {
        if (!this.state.currentDoc) return;
        const index = this.state.currentIndex;
        const text = this.state.sentences[index].substring(0, 40) + "...";

        try {
            await fetch(`/api/documents/${this.state.currentDoc.id}/bookmarks`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sentenceIndex: index, text })
            });
            this.showToast('Marcador adicionado!');
            await this.loadBookmarks();
        } catch (e) {
            this.showToast('Erro ao salvar marcador.', 'danger');
        }
    }

    async deleteBookmark(index) {
        try {
            await fetch(`/api/documents/${this.state.currentDoc.id}/bookmarks/${index}`, {
                method: 'DELETE'
            });
            this.showToast('Marcador removido.');
            await this.loadBookmarks();
        } catch (e) {
            this.showToast('Erro ao excluir marcador.', 'danger');
        }
    }

    async loadAnnotations() {
        try {
            const res = await fetch(`/api/documents/${this.state.currentDoc.id}/annotations`);
            this.state.annotations = await res.json();
            this.applyHighlightsAndNotesStyles();
            this.renderSidebarContent();
        } catch (e) {
            console.error('Erro ao ler anotacoes:', e);
        }
    }

    applyHighlightsAndNotesStyles() {
        // Limpar anotações anteriores
        document.querySelectorAll('.text-segment').forEach(el => {
            el.className = 'text-segment';
            if (el.id === `sent-${this.state.currentIndex}`) el.classList.add('active');
            
            const childNote = el.querySelector('.note-indicator');
            if (childNote) childNote.remove();
        });

        // Aplicar as da lista
        this.state.annotations.forEach(ann => {
            const el = document.getElementById(`sent-${ann.sentenceIndex}`);
            if (el) {
                if (ann.color) el.classList.add(ann.color);
                
                if (ann.note) {
                    const indicator = document.createElement('span');
                    indicator.className = 'note-indicator';
                    indicator.innerHTML = '<i class="fa-solid fa-comment-dots"></i>';
                    indicator.title = ann.note;
                    indicator.onclick = (e) => {
                        e.stopPropagation();
                        this.openNoteModal(ann.sentenceIndex);
                    };
                    el.appendChild(indicator);
                }
            }
        });
    }

    // --- CONTROLE DE SELEÇÃO DE TEXTO PARA POP-OVER ---
    handleTextSelection() {
        const selection = window.getSelection();
        const selectedText = selection.toString().trim();
        
        if (selectedText.length === 0) {
            this.dom.selectionPopover.style.display = 'none';
            return;
        }

        // Tenta achar se a seleção ocorreu dentro de um elemento de frase
        let node = selection.anchorNode;
        while (node && node.nodeType !== Node.ELEMENT_NODE) {
            node = node.parentNode;
        }
        
        if (node && node.classList.contains('text-segment')) {
            const sentenceId = node.id;
            const index = parseInt(sentenceId.split('-')[1]);
            this.state.selectedSentenceIndex = index;

            // Posiciona o popover acima da seleção
            const range = selection.getRangeAt(0);
            const rect = range.getBoundingClientRect();
            
            // Exibir botão de exclusão apenas se já houver anotação
            const hasAnnotation = this.state.annotations.some(a => a.sentenceIndex === index);
            this.dom.removeHighlightBtn.style.display = hasAnnotation ? 'flex' : 'none';

            this.dom.selectionPopover.style.display = 'flex';
            
            // Calcula posições com margens seguras
            const popoverWidth = this.dom.selectionPopover.offsetWidth || 230;
            const popoverHeight = this.dom.selectionPopover.offsetHeight || 38;
            
            this.dom.selectionPopover.style.left = `${rect.left + rect.width/2 - popoverWidth/2}px`;
            this.dom.selectionPopover.style.top = `${rect.top - popoverHeight - 8 + window.scrollY}px`;
        } else {
            this.dom.selectionPopover.style.display = 'none';
        }
    }

    async applyHighlight(colorClass) {
        const index = this.state.selectedSentenceIndex;
        if (index === null) return;
        
        // Verifica se há nota existente para preservar
        const existing = this.state.annotations.find(a => a.sentenceIndex === index);
        const note = existing ? existing.note : null;

        try {
            await fetch(`/api/documents/${this.state.currentDoc.id}/annotations`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sentenceIndex: index, color: colorClass, note })
            });
            
            window.getSelection().removeAllRanges();
            this.dom.selectionPopover.style.display = 'none';
            
            await this.loadAnnotations();
        } catch (e) {
            this.showToast('Erro ao destacar frase.', 'danger');
        }
    }

    async removeHighlight() {
        const index = this.state.selectedSentenceIndex;
        if (index === null) return;

        try {
            await fetch(`/api/documents/${this.state.currentDoc.id}/annotations/${index}`, {
                method: 'DELETE'
            });
            
            window.getSelection().removeAllRanges();
            this.dom.selectionPopover.style.display = 'none';
            this.showToast('Realce e notas removidos.');
            
            await this.loadAnnotations();
        } catch (e) {
            this.showToast('Erro ao remover realce.', 'danger');
        }
    }

    // --- MODAL DE ANOTAÇÕES ---
    openNoteModalFromSelection() {
        const index = this.state.selectedSentenceIndex;
        this.dom.selectionPopover.style.display = 'none';
        window.getSelection().removeAllRanges();
        this.openNoteModal(index);
    }

    openNoteModal(index) {
        this.state.selectedSentenceIndex = index;
        const text = this.state.sentences[index];
        this.dom.modalSentencePreview.innerText = `"${text}"`;
        
        const existing = this.state.annotations.find(a => a.sentenceIndex === index);
        this.dom.noteText.value = existing ? (existing.note || '') : '';
        
        this.dom.noteModal.style.display = 'flex';
        this.dom.noteText.focus();
    }

    closeNoteModal() {
        this.dom.noteModal.style.display = 'none';
        this.dom.noteText.value = '';
    }

    async saveQuickNote() {
        const index = this.state.currentIndex;
        const noteTextVal = document.getElementById('quickNoteInput').value.trim();

        if (index === null || !this.state.currentDoc) {
            this.showToast('Abra um documento para salvar notas.', 'danger');
            return;
        }

        if (!noteTextVal) {
            this.showToast('Escreva algo na nota.', 'danger');
            return;
        }

        const existing = this.state.annotations.find(a => a.sentenceIndex === index);
        const color = existing ? existing.color : 'highlight-yellow';

        try {
            await fetch(`/api/documents/${this.state.currentDoc.id}/annotations`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sentenceIndex: index, color, note: noteTextVal })
            });

            this.showToast('Nota rápida salva!');
            document.getElementById('quickNoteInput').value = '';
            await this.loadAnnotations();
        } catch (e) {
            this.showToast('Erro ao salvar nota.', 'danger');
        }
    }

    async saveNote() {
        const index = this.state.selectedSentenceIndex;
        const noteTextVal = this.dom.noteText.value.trim();
        
        if (index === null) return;

        const existing = this.state.annotations.find(a => a.sentenceIndex === index);
        // Usa a cor existente ou amarela padrão se for criar uma anotação nova com nota
        const color = existing ? existing.color : 'highlight-yellow';

        try {
            if (noteTextVal === '') {
                // Se a nota foi limpa e não há cor (ou cor padrão limpa), removemos
                if (!existing || existing.color === 'highlight-yellow') {
                    await fetch(`/api/documents/${this.state.currentDoc.id}/annotations/${index}`, { method: 'DELETE' });
                } else {
                    // Mantém apenas o destaque de cor, apaga a nota
                    await fetch(`/api/documents/${this.state.currentDoc.id}/annotations`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ sentenceIndex: index, color: existing.color, note: null })
                    });
                }
            } else {
                await fetch(`/api/documents/${this.state.currentDoc.id}/annotations`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ sentenceIndex: index, color, note: noteTextVal })
                });
            }
            
            this.showToast('Anotação salva!');
            this.closeNoteModal();
            await this.loadAnnotations();
        } catch (e) {
            this.showToast('Erro ao salvar anotação.', 'danger');
        }
    }

    // --- BUSCA DE DICIONÁRIO ---
    lookupWordFromSelection() {
        const selection = window.getSelection();
        const word = selection.toString().trim();
        this.dom.selectionPopover.style.display = 'none';
        
        if (!word) return;
        
        // Remove pontuações no fim
        const cleanWord = word.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"");
        this.openDictModal(cleanWord);
    }

    async openDictModal(word) {
        this.dom.dictWord.innerText = `Significado: "${word}"`;
        this.dom.dictLoading.style.display = 'block';
        this.dom.dictResult.style.display = 'none';
        this.dom.dictModal.style.display = 'flex';

        try {
            // Tenta API pública de dicionário em inglês
            const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`);
            
            if (res.ok) {
                const data = await res.json();
                const item = data[0];
                
                let html = `<h4>Fonética: <code>${item.phonetics[0]?.text || ''}</code></h4>`;
                
                item.meanings.forEach(m => {
                    html += `<p style="margin-top:10px;"><strong>[${m.partOfSpeech}]</strong></p>`;
                    m.definitions.slice(0, 3).forEach((def, idx) => {
                        html += `
                            <div class="dict-definition-item">
                                ${idx+1}. ${def.definition}
                                ${def.example ? `<br><small style="color:var(--text-secondary); font-style:italic;">Exemplo: "${def.example}"</small>` : ''}
                            </div>`;
                    });
                });
                
                this.dom.dictResult.innerHTML = html;
            } else {
                // Se falhar (ex: palavra em português), fornece links úteis na interface
                this.dom.dictResult.innerHTML = `
                    <p>Definição direta não disponível (língua não suportada pela API integrada).</p>
                    <p style="margin-top: 15px;">Dica: Você pode pesquisar termos em português no Wikicionário:</p>
                    <a href="https://pt.wiktionary.org/wiki/${encodeURIComponent(word)}" target="_blank" class="btn btn-primary" style="margin-top: 10px; text-decoration:none;">
                        <i class="fa-solid fa-square-arrow-up-right"></i> Ver no Wikicionário
                    </a>
                `;
            }
        } catch (e) {
            this.dom.dictResult.innerHTML = `<p>Erro ao conectar ao servidor de dicionário.</p>`;
        } finally {
            this.dom.dictLoading.style.display = 'none';
            this.dom.dictResult.style.display = 'block';
        }
    }

    closeDictModal() {
        this.dom.dictModal.style.display = 'none';
    }

    // --- PAINEL LATERAL (Bookmarks/Notes/Outline) ---
    toggleSidebar() {
        this.dom.sidePanel.classList.toggle('open');
        if (this.dom.sidePanel.classList.contains('open')) {
            this.renderSidebarContent();
        }
    }

    switchPanelTab(tab) {
        this.state.activePanelTab = tab;
        document.getElementById('ptab-bookmarks').classList.toggle('active', tab === 'bookmarks');
        document.getElementById('ptab-notes').classList.toggle('active', tab === 'notes');
        document.getElementById('ptab-outline').classList.toggle('active', tab === 'outline');
        this.renderSidebarContent();
    }

    async renderSidebarContent() {
        const container = this.dom.panelContent;
        container.innerHTML = '';

        if (this.state.activePanelTab === 'bookmarks') {
            if (this.state.bookmarks.length === 0) {
                container.innerHTML = '<p class="text-muted" style="text-align:center; margin-top:20px;">Nenhum marcador adicionado.</p>';
                return;
            }

            this.state.bookmarks.forEach(bm => {
                const item = document.createElement('div');
                item.className = 'bookmark-item';
                const pageNum = this.state.pageMap[bm.sentenceIndex] || 1;
                item.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <small>Pág. ${pageNum} • Frase ${bm.sentenceIndex + 1}</small>
                        <i class="fa-solid fa-trash-can text-danger" onclick="app.deleteBookmark(${bm.sentenceIndex}); event.stopPropagation();" title="Apagar Marcador" style="font-size:0.8rem; padding:4px;"></i>
                    </div>
                    <p>"${bm.text}"</p>
                `;
                item.onclick = () => this.jumpToSentence(bm.sentenceIndex);
                container.appendChild(item);
            });

        } else if (this.state.activePanelTab === 'notes') {
            const notes = this.state.annotations.filter(a => a.note);
            if (notes.length === 0) {
                container.innerHTML = '<p class="text-muted" style="text-align:center; margin-top:20px;">Nenhuma anotação de texto encontrada.</p>';
                return;
            }

            notes.forEach(ann => {
                const item = document.createElement('div');
                item.className = 'note-panel-item';
                const pageNum = this.state.pageMap[ann.sentenceIndex] || 1;
                const sentenceSnippet = this.state.sentences[ann.sentenceIndex].substring(0, 50) + "...";
                item.innerHTML = `
                    <small>Pág. ${pageNum} • Frase ${ann.sentenceIndex + 1}</small>
                    <p style="font-style:italic;">"${sentenceSnippet}"</p>
                    <div class="note-badge-text">
                        <i class="fa-regular fa-comment"></i> ${ann.note}
                    </div>
                `;
                item.onclick = () => this.jumpToSentence(ann.sentenceIndex);
                container.appendChild(item);
            });

        } else if (this.state.activePanelTab === 'outline') {
            // Tenta obter o índice nativo do PDF via PDF.js
            if (!this.state.pdfDoc) {
                container.innerHTML = '<p class="text-muted" style="text-align:center; margin-top:20px;">Sumário não disponível.</p>';
                return;
            }

            try {
                const outline = await this.state.pdfDoc.getOutline();
                if (!outline || outline.length === 0) {
                    container.innerHTML = '<p class="text-muted" style="text-align:center; margin-top:20px;">Este PDF não possui sumário de capítulos nativo.</p>';
                    return;
                }

                // Renderiza itens recursivamente (apenas primeiro nível para simplificar)
                outline.forEach(item => {
                    const div = document.createElement('div');
                    div.className = 'outline-item';
                    div.innerHTML = `<i class="fa-solid fa-folder-open" style="color:var(--accent); margin-right:8px;"></i> ${item.title}`;
                    
                    div.onclick = async () => {
                        // Resolve o destino da página a partir do objeto ref do PDF.js
                        if (item.dest) {
                            let destObj = item.dest;
                            if (typeof destObj === 'string') {
                                destObj = await this.state.pdfDoc.getDestination(destObj);
                            }
                            
                            const ref = destObj[0];
                            const pageNum = await this.state.pdfDoc.getPageIndex(ref) + 1;
                            
                            // Acha a primeira frase pertencente a esta página
                            const sentenceIndex = this.state.pageMap.indexOf(pageNum);
                            if (sentenceIndex > -1) {
                                this.jumpToSentence(sentenceIndex);
                            } else {
                                this.showToast(`Pulando para Página ${pageNum}`);
                                if (this.state.activeTab === 'pdf') {
                                    this.renderPdfPage(pageNum);
                                }
                            }
                        }
                    };
                    container.appendChild(div);
                });
            } catch (e) {
                container.innerHTML = '<p class="text-muted" style="text-align:center; margin-top:20px;">Erro ao carregar sumário.</p>';
            }
        }
    }

    jumpToSentence(index) {
        const wasPlaying = this.state.isPlaying;
        this.stop();
        this.state.currentIndex = index;
        this.highlightSentence(index);
        this.updatePlaybackProgressBar();
        this.scrollToActiveSentence();
        
        if (wasPlaying) this.play();
    }

    // --- NAVEGAÇÃO ENTRE TELAS ---
    showView(viewName) {
        document.querySelectorAll('.app-view').forEach(v => { v.classList.remove('active'); v.style.display = 'none'; });
        document.querySelectorAll('.menu-item').forEach(m => m.classList.remove('active'));
        const viewMap = { dashboard:'view-dashboard', library:'view-library', reader:'view-reader', bookmarks:'view-bookmarks', annotations: 'view-annotations', stats:'view-stats' };
        const menuMap = { dashboard:'menu-inicio', library:'menu-biblioteca', reader:'menu-leitura', bookmarks:'menu-marcadores', annotations: 'menu-anotacoes', stats:'menu-estatisticas' };

        const viewEl = document.getElementById(viewMap[viewName]);
        if (viewEl) {
            viewEl.style.display = viewName === 'reader' ? 'flex' : 'block';
            viewEl.classList.add('active');
        }

        const menuEl = document.getElementById(menuMap[viewName]);
        if (menuEl) menuEl.classList.add('active');

        const readerMenu = document.getElementById('menu-leitura');
        if (readerMenu) readerMenu.style.display = this.state.currentDoc ? 'flex' : 'none';

        if (viewName === 'dashboard' || viewName === 'library') this.loadRecentFiles();
        if (viewName === 'annotations') this.renderAllAnnotations();
        if (viewName === 'bookmarks') this.renderAllBookmarks();
    }

    async renderAllBookmarks() {
        const container = document.getElementById('bookmarksViewContent');
        if (!container) return;

        try {
            const docsRes = await fetch('/api/documents');
            const docs = await docsRes.json();

            let allHtml = '';
            let totalFound = 0;

            for (const dInfo of docs) {
                const res = await fetch(`/api/documents/${dInfo.id}/bookmarks`);
                const bookmarks = await res.json();

                if (bookmarks.length > 0) {
                    totalFound += bookmarks.length;
                    const escapedFileName = this.escapeHTML(dInfo.fileName);
                    const escapedId = this.escapeHTML(dInfo.id);

                    allHtml += `
                        <div class="bookmark-group" style="margin-bottom: 25px;">
                            <h3 style="font-size: 1.1rem; color: #F59E0B; margin-bottom: 12px; border-bottom: 1px solid #EDEFF3; padding-bottom: 5px;">
                                <i class="fa-solid fa-book-bookmark"></i> ${escapedFileName}
                            </h3>
                            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px;">
                                ${bookmarks.map(bm => `
                                    <div class="bookmark-item" onclick="app.loadDocument('${escapedId}').then(() => app.jumpToSentence(${bm.sentenceIndex}))" style="background: white; border: 1px solid #E2E8F0; padding: 12px; border-radius: 10px; cursor: pointer;">
                                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px;">
                                            <small style="color: #8A9FB4; font-weight: 600;">Frase ${bm.sentenceIndex + 1}</small>
                                            <i class="fa-solid fa-trash-can" onclick="event.stopPropagation(); app.deleteGlobalBookmark('${escapedId}', ${bm.sentenceIndex})" style="color: #FF4D4D; font-size: 0.8rem; padding: 5px;"></i>
                                        </div>
                                        <p style="font-size: 0.85rem; color: #1B2F4D; line-height: 1.4;">"${this.escapeHTML(bm.text)}"</p>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    `;
                }
            }

            if (totalFound === 0) {
                container.innerHTML = '<p style="color:#8A9FB4;text-align:center;padding:40px 0;">Você ainda não possui marcadores salvos.</p>';
            } else {
                container.innerHTML = `<div style="background: #fff; border-radius: 16px; border: 1px solid #E2E8F0; padding: 20px;">${allHtml}</div>`;
            }
        } catch (e) {
            console.error(e);
            container.innerHTML = '<p style="color:#FF4D4D;text-align:center;padding:40px 0;">Erro ao carregar marcadores.</p>';
        }
    }

    async deleteGlobalBookmark(docId, sentenceIndex) {
        if (!confirm('Excluir este marcador?')) return;
        try {
            await fetch(`/api/documents/${docId}/bookmarks/${sentenceIndex}`, { method: 'DELETE' });
            this.showToast('Marcador removido.');
            this.renderAllBookmarks();
        } catch (e) {
            this.showToast('Erro ao excluir.', 'danger');
        }
    }

    async renderAllAnnotations() {
        const container = document.getElementById('annotationsViewContent');
        if (!container) return;

        try {
            const docsRes = await fetch('/api/documents');
            const docs = await docsRes.json();

            let allAnnotationsHtml = '';
            let totalFound = 0;

            // Fetch annotations and relevant docs in parallel
            const results = await Promise.all(docs.map(async (dInfo) => {
                const annRes = await fetch(`/api/documents/${dInfo.id}/annotations`);
                const annotations = await annRes.json();
                const docNotes = annotations.filter(a => a.note);

                if (docNotes.length > 0) {
                    const docFullRes = await fetch(`/api/documents/${dInfo.id}`);
                    const docFull = await docFullRes.json();
                    return { docFull, docNotes };
                }
                return null;
            }));

            for (const res of results) {
                if (!res) continue;
                const { docFull, docNotes } = res;
                totalFound += docNotes.length;

                const escapedFileName = this.escapeHTML(docFull.fileName);
                const escapedDocId = this.escapeHTML(docFull.id);

                allAnnotationsHtml += `
                    <div class="annotation-group" style="grid-column: 1 / -1; margin-top: 20px;">
                        <h3 style="font-size: 1.1rem; color: var(--accent); margin-bottom: 15px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                            <i class="fa-solid fa-book"></i> ${escapedFileName}
                        </h3>
                        <div class="annotation-cards-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 15px;">
                            ${docNotes.map(ann => {
                                const preview = docFull.sentences[ann.sentenceIndex] || "Texto não disponível";
                                return `
                                <div class="note-panel-item" onclick="app.loadDocument('${escapedDocId}').then(() => app.jumpToSentence(${ann.sentenceIndex}))" style="background: white; border: 1px solid #E2E8F0; padding: 15px; border-radius: 12px; cursor: pointer;">
                                    <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
                                        <small style="color: var(--text-muted); font-weight: 600;">Frase ${ann.sentenceIndex + 1}</small>
                                        <span style="width: 12px; height: 12px; border-radius: 50%; background: ${this._getHighlightColor(ann.color)}"></span>
                                    </div>
                                    <p style="font-size: 0.85rem; color: var(--text-secondary); font-style: italic; margin-bottom: 10px; border-left: 3px solid #EDEFF3; padding-left: 10px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;">
                                        "${this.escapeHTML(preview)}"
                                    </p>
                                    <div style="background: #F8FAFC; padding: 10px; border-radius: 8px; font-size: 0.9rem; color: var(--text-primary); border-left: 3px solid var(--accent);">
                                        <i class="fa-regular fa-comment"></i> ${this.escapeHTML(ann.note)}
                                    </div>
                                </div>
                            `;}).join('')}
                        </div>
                    </div>
                `;
            }

            if (totalFound === 0) {
                container.innerHTML = '<p style="color:#8A9FB4;text-align:center;padding:40px 0;grid-column:1/-1;">Você ainda não possui anotações em nenhum documento.</p>';
            } else {
                container.innerHTML = allAnnotationsHtml;
            }

        } catch (e) {
            console.error('Erro ao carregar anotações:', e);
            container.innerHTML = '<p style="color:#FF4D4D;text-align:center;padding:40px 0;grid-column:1/-1;">Erro ao carregar anotações.</p>';
        }
    }

    _getHighlightColor(colorClass) {
        switch(colorClass) {
            case 'highlight-yellow': return '#FFEB3B';
            case 'highlight-green': return '#4CAF50';
            case 'highlight-blue': return '#2196F3';
            case 'highlight-pink': return '#E91E63';
            default: return '#FFEB3B';
        }
    }

    goHome() {
        this.stop();
        this.state.currentDoc = null;
        this.showView('dashboard');
    }

    goReader() {
        const readerMenu = document.getElementById('menu-leitura');
        if (readerMenu) readerMenu.style.display = 'flex';
        this.showView('reader');
        this.switchTab('focus');
    }

    // --- MODAIS GERAIS ---
    toggleShortcutsModal() {
        const disp = this.dom.shortcutsModal.style.display;
        this.dom.shortcutsModal.style.display = (disp === 'flex') ? 'none' : 'flex';
    }

    closeAllModals() {
        this.closeNoteModal();
        this.closeDictModal();
        this.dom.shortcutsModal.style.display = 'none';
        this.dom.selectionPopover.style.display = 'none';
    }

    // --- TEMA CLARO / ESCURO ---
    toggleTheme() {
        if (this.state.themeMode === 'dark') {
            this.setThemeMode('sepia');
        } else {
            this.setThemeMode('dark');
        }
    }

    // --- CONTROLE DE ABAS DA GAVETA DE AJUSTES ---
    switchDrawerTab(tab) {
        document.getElementById('dtab-audio').classList.toggle('active', tab === 'audio');
        document.getElementById('dtab-reading').classList.toggle('active', tab === 'reading');
        document.getElementById('dpanel-audio').classList.toggle('active', tab === 'audio');
        document.getElementById('dpanel-reading').classList.toggle('active', tab === 'reading');
    }

    // --- CONTROLES DE AJUSTE DE APARÊNCIA ---
    changeFontFamily(val) {
        this.state.fontFamily = val;
        this.applyReadingAppearance();
        this.saveSettings({ fontFamily: val });
    }

    changeFontSize(val) {
        this.state.fontSize = parseInt(val);
        document.getElementById('fontSizeVal').innerText = `${val}px`;
        this.applyReadingAppearance();
        this.saveSettings({ fontSize: this.state.fontSize });
    }

    changeFontWeight(val) {
        this.state.fontWeight = val;
        this.applyReadingAppearance();
        this.saveSettings({ fontWeight: val });
    }

    changeLineHeight(val) {
        this.state.lineHeight = parseFloat(val);
        document.getElementById('lineHeightVal').innerText = this.state.lineHeight.toFixed(1);
        this.applyReadingAppearance();
        this.saveSettings({ lineHeight: this.state.lineHeight });
    }

    changeTextAlign(val) {
        this.state.textAlign = val;
        this.applyReadingAppearance();
        this.saveSettings({ textAlign: val });
    }

    changePageMargin(val) {
        this.state.pageMargin = val;
        this.applyReadingAppearance();
        this.saveSettings({ pageMargin: val });
    }

    changePageMode(val) {
        this.state.pageMode = val;
        this.saveSettings({ pageMode: val });
        this.renderText();
        this.showToast(`Modo de leitura alterado para: ${val === 'page' ? 'Página por Página' : 'Scroll Contínuo'}`);
    }

    setThemeMode(theme) {
        this.state.themeMode = theme;
        this.applyThemeClass();
        this.saveSettings({ themeMode: theme });
        
        document.querySelectorAll('.theme-dot').forEach(el => el.classList.remove('active'));
        const activeDot = document.querySelector(`.theme-dot-${theme}`);
        if (activeDot) activeDot.classList.add('active');
        
        this.showToast(`Tema ${theme.toUpperCase()} ativado.`);
    }

    applyThemeClass() {
        document.body.classList.remove('theme-dark', 'theme-light', 'theme-sepia', 'theme-slate', 'theme-emerald', 'theme-contrast');
        document.body.classList.add(`theme-${this.state.themeMode}`);
    }

    applyReadingAppearance() {
        const display = this.dom.textDisplay;
        display.style.fontFamily = this.state.fontFamily;
        display.style.fontSize = `${this.state.fontSize}px`;
        display.style.fontWeight = this.state.fontWeight;
        display.style.lineHeight = this.state.lineHeight;
        display.style.textAlign = this.state.textAlign;
        
        display.className = 'reader-content-width';
        display.classList.remove('margin-narrow', 'margin-normal', 'margin-wide');
        display.classList.add(`margin-${this.state.pageMargin}`);

        const bookView = document.getElementById('bookPageView');
        if (bookView && bookView.style.display === 'block') {
            bookView.style.fontFamily = this.state.fontFamily;
            bookView.style.fontSize = `${this.state.fontSize}px`;
            bookView.style.fontWeight = this.state.fontWeight;
            bookView.style.lineHeight = this.state.lineHeight;
            bookView.style.textAlign = this.state.textAlign;
            bookView.className = `book-page-content theme-${this.state.themeMode} margin-${this.state.pageMargin}`;
        }
    }

    renderBookPageView(pageNum) {
        let bookView = document.getElementById('bookPageView');
        if (!bookView) {
            bookView = document.createElement('div');
            bookView.id = 'bookPageView';
            this.dom.pdfCanvas.parentNode.appendChild(bookView);
        }
        bookView.style.display = 'block';
        
        bookView.innerHTML = '';
        const pageSentences = [];
        this.state.sentences.forEach((sentence, index) => {
            if (this.state.pageMap[index] === pageNum) {
                pageSentences.push({ sentence, index });
            }
        });
        
        pageSentences.forEach(({ sentence, index }) => {
            const span = document.createElement('span');
            span.id = `book-sent-${index}`;
            span.className = 'text-segment book-text-segment';
            if (index === this.state.currentIndex) span.classList.add('active');
            span.innerText = sentence + ' ';
            
            span.addEventListener('dblclick', () => {
                this.stop();
                this.state.currentIndex = index;
                this.updatePlaybackProgressBar();
                this.play();
            });
            bookView.appendChild(span);
        });

        bookView.className = `book-page-content theme-${this.state.themeMode} margin-${this.state.pageMargin}`;
        bookView.style.fontFamily = this.state.fontFamily;
        bookView.style.fontSize = `${this.state.fontSize}px`;
        bookView.style.fontWeight = this.state.fontWeight;
        bookView.style.lineHeight = this.state.lineHeight;
        bookView.style.textAlign = this.state.textAlign;
        
        this.highlightBookSentence(this.state.currentIndex);
    }

    highlightBookSentence(index) {
        const oldActive = document.querySelector('.book-text-segment.active');
        if (oldActive) oldActive.classList.remove('active');
        
        const activeEl = document.getElementById(`book-sent-${index}`);
        if (activeEl) {
            activeEl.classList.add('active');
        }
    }

    // --- INTERFACE DE CARREGAMENTO E TOASTS ---
    showLoading(show, text = "Carregando...") {
        this.dom.loading.style.display = show ? 'flex' : 'none';
        this.dom.loadingText.innerText = text;
        if (!show) {
            this.dom.ocrBadge.style.display = 'none';
            this.dom.loadingProgressContainer.style.display = 'none';
        }
    }

    escapeHTML(str) {
        if (!str) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    showToast(msg, type = 'info') {
        const container = document.getElementById('toastContainer');
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        
        let iconClass = 'fa-solid fa-circle-info';
        if (type === 'success') iconClass = 'fa-solid fa-circle-check';
        if (type === 'danger') iconClass = 'fa-solid fa-triangle-exclamation';

        toast.innerHTML = `<i class="${iconClass}"></i> <span>${msg}</span>`;
        container.appendChild(toast);

        // Remove após animação
        setTimeout(() => {
            toast.style.animation = 'toastSlideUp 0.3s cubic-bezier(0.18, 0.89, 0.32, 1.28) reverse';
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }
}

// Inicialização Global
const app = new App();
window.app = app;
window.addEventListener('DOMContentLoaded', () => app.init());
