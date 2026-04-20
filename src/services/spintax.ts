// src/services/spintax.ts

export function processarSpintax(textoBruto: string): string {
    // Expressão Regular (Regex) para encontrar tudo que está entre chaves {}
    const regex = /\{([^{}]+)\}/g;

    // O replace vai rodar para cada bloco de chaves que ele achar no texto
    return textoBruto.replace(regex, (match, grupoDePalavras) => {
        // Pega algo como "Olá|Oi|Fala" e transforma em um array: ['Olá', 'Oi', 'Fala']
        const opcoes = grupoDePalavras.split('|');
        
        // Sorteia um número de 0 até o tamanho do array
        const indiceSorteado = Math.floor(Math.random() * opcoes.length);
        
        // Retorna a palavra sorteada
        return opcoes[indiceSorteado];
    });
}