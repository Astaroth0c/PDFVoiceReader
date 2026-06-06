@echo off
:: Configura codificação de caracteres UTF-8 para exibir acentos corretamente
chcp 65001 > nul
title PDF Voice Reader Pro - Inicializador

echo ======================================================
echo          PDF Voice Reader Pro - Inicializador
echo ======================================================
echo.

:: 1. Verificar se o Node.js está instalado
node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERRO] O Node.js não foi encontrado no seu sistema.
    echo.
    echo Por favor, instale o Node.js antes de continuar.
    echo Você pode baixá-lo em: https://nodejs.org/
    echo.
    pause
    exit /b
)

:: 2. Verificar dependências (node_modules)
if not exist node_modules (
    echo [INFO] Pasta 'node_modules' não encontrada. Instalando dependências...
    echo Isso pode levar alguns instantes...
    echo.
    call npm install
    if %errorlevel% neq 0 (
        echo.
        echo [ERRO] Ocorreu um erro ao instalar as dependências.
        echo Verifique sua conexão com a internet e tente novamente.
        echo.
        pause
        exit /b
    )
    echo.
    echo [SUCESSO] Dependências instaladas com sucesso!
    echo.
)

:: 3. Iniciar o servidor
echo [INFO] Iniciando o servidor do leitor de PDF...
echo O navegador abrirá automaticamente em instantes.
echo Para encerrar o aplicativo, feche esta janela do prompt de comando.
echo.
npm start
