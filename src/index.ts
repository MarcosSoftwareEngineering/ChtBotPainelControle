import { client } from './services/whatsapp';
// @ts-ignore
import { processarFila } from './services/worker';
import './server';
import fs from 'fs';
import path from 'path';
import db from './database/connection';

async function iniciarSistema() {
    console.log('🚀 Iniciando o Motor de Disparo...');

    try {
        const { runMigrations } = require('./database/migrations');
        runMigrations();
    } catch (error) {
        console.error('\n❌ ERRO CRÍTICO DE ARQUITETURA:');
        console.error('O arquivo "migrations.ts" não foi encontrado na pasta database.');
        console.error('Verifique se você renomeou o arquivo corretamente para migrations.ts\n');
        process.exit(1);
    }

    console.log('Iniciando o serviço do WhatsApp...');

    // ✅ Conectado com sucesso
    client.on('ready', async () => {
        console.log('✅ WhatsApp conectado!');
        await client.sendPresenceUnavailable();
        console.log('👻 Modo invisível ativado!');
    });

    // 🧹 Autolimpeza ao desconectar
    client.on('disconnected', async (reason) => {
        console.log(`\n⚠️ WhatsApp desconectado! Motivo: ${reason}`);
        console.log('🧹 Iniciando limpeza automática...');

        try {
            db.prepare('DELETE FROM Sessao').run();
            console.log('🗑️ Sessão removida do banco.');

            const sessionPath = path.resolve(__dirname, '../sessao_whatsapp');
            if (fs.existsSync(sessionPath)) {
                fs.rmSync(sessionPath, { recursive: true, force: true });
                console.log('🗑️ Arquivos de sessão apagados.');
            }

            await client.destroy();

        } catch (err) {
            console.error('Erro na limpeza:', err);
        }

        console.log('🔄 Reiniciando em 5 segundos...');
        setTimeout(() => {
            client.initialize();
            console.log('📱 Novo QR Code gerado! Aguardando leitura...');
        }, 5000);
    });

    // Inicializar depois dos eventos
    client.initialize();
    
    processarFila();
}

iniciarSistema();