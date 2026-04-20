/**
 * Limpa e formata o número de telefone para o padrão do WhatsApp.
 * - Remove caracteres especiais
 * - Garante DDI 55 se necessário
 * - Adiciona sufixo obrigatório @c.us
 */
export const limparNumero = (numeroBruto: string): string => {
    if (!numeroBruto) return '';

    // Remove tudo que não for dígito
    let numeroLimpo = numeroBruto.replace(/\D/g, '');

    // Remove zero inicial (comum em listas de Excel)
    if (numeroLimpo.startsWith('0')) {
        numeroLimpo = numeroLimpo.substring(1);
    }

    // Se for número local (10 ou 11 dígitos), adiciona 55
    if (numeroLimpo.length >= 10 && numeroLimpo.length <= 11 && !numeroLimpo.startsWith('55')) {
        numeroLimpo = `55${numeroLimpo}`;
    }

    // Retorna no formato obrigatório do WhatsApp
    return `${numeroLimpo}@c.us`;
};

/**
 * Processa um texto massivo (copia e cola) e retorna um array de objetos.
 */
export const parseEntradaMassiva = (textoMassivo: string, templatePadrao: string) => {
    if (!textoMassivo) return [];
    
    const linhas = textoMassivo.split('\n');
    const resultados = [];

    for (const linha of linhas) {
        const linhaLimpa = linha.trim();
        if (!linhaLimpa) continue;

        let telefoneFinal = '';
        let mensagemFinal = templatePadrao;

        // Verifica se o usuário colou no formato "numero;mensagem"
        if (linhaLimpa.includes(';')) {
            const partes = linhaLimpa.split(';');
            telefoneFinal = limparNumero(partes[0]);
            
            const saudacaoEsquerda = partes.slice(1).join(';').trim();

            // Junta a saudação da esquerda com o texto padrão da direita
            if (templatePadrao && templatePadrao.trim() !== '') {
                mensagemFinal = `${saudacaoEsquerda} ${templatePadrao.trim()}`;
            } else {
                mensagemFinal = saudacaoEsquerda;
            }
        } else {
            // Formato normal (só o número). Usa apenas o texto da caixa da direita.
            telefoneFinal = limparNumero(linhaLimpa);
        }

        // Só adiciona se o telefone for minimamente válido (mínimo 12 dígitos + @c.us)
        if (telefoneFinal.replace(/\D/g, '').length >= 12) {
            resultados.push({
                telefone: telefoneFinal,
                mensagem: mensagemFinal
            });
        }
    }

    return resultados;
};
