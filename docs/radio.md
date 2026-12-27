# Rádio ao vivo

A API transmite uma programação só: quem liga o som do site entra na música que já está tocando.

| Peça | Arquivo |
|---|---|
| Transmissão e programação | `src/services/radioStation.ts` |
| Locutor: o que dizer e quando | `src/services/announcer.ts` |
| Falas: banco, armazém e importação | `src/services/announcerService.ts` |
| Regras do admin e limite de ouvintes | `src/services/radioService.ts` |
| Corte, volume e conversão (ffmpeg) | `src/services/trackCutter.ts` |
| Armazém de objetos (S3) | `src/services/radioStore.ts` |
| Rotas | `src/controllers/radioController.ts`, `src/docs/paths/radio.yaml` |

## Como funciona

- A programação anda pelo relógio, com ou sem ouvintes. O áudio só é buscado no armazém enquanto alguém ouve.
- Cada música é sorteada na hora: primeiro as que nunca tocaram, depois só entre o quarto que está há mais tempo parado. Uma música volta depois de pelo menos três quartos das outras, sem repetir artista em seguida quando dá.
- O que já tocou fica em `history.json` no armazém: reiniciar ou publicar não zera. A mesma música com grafias diferentes conta como uma (`src/utils/songKey.ts`).
- O ouvinte recebe 5 segundos de folga para a rede oscilar sem engasgo. `GET /radio/now` já desconta esse atraso.
- Todo trecho tem o mesmo formato (MP3, 128 kbps constantes, 44,1 kHz, estéreo, sem cabeçalho): é o que permite emendar um no outro. Não grave no armazém um arquivo que não passou por `cutTrack`.
- `listeners`, em `/radio/now`, é o número de conexões abertas: a mesma pessoa em duas abas conta duas vezes.
- O estado fica na memória: a API precisa rodar em **uma instância só**. Reiniciar começa outra programação, e o site sintoniza de novo sozinho.
- Limites: 500 ouvintes ao todo (`MAX_LISTENERS`) e 5 por endereço. Cada ouvinte usa 128 kbps, cerca de 58 MB por hora; 500 juntos, 64 Mbps. Para ir além, aumente antes o limite de arquivos abertos do container (1024).

## Locutor

O Byte fala entre uma música e outra, em um intervalo sorteado de 8 a 14 minutos. `/radio/now` responde com `talking: true` e o nome dele no lugar da música.

- **Hora certa:** pelo menos 25 minutos entre uma e outra. É montada na hora com bipes, abertura, hora e minuto, no fuso de Salvador, já contando os 5 segundos de folga e a duração da abertura.
- **Outras falas:** sorteadas entre as que combinam com o horário e o dia (`LINES`), sem repetir as 12 últimas.
- Sem nenhuma gravação, a rádio toca só músicas.
- **Idiomas:** `/radio/stream?lang=en` recebe as falas em inglês, de `assets/announcer/en/`, com os mesmos nomes; a música e o instante são os mesmos para todos. A fala mais curta é completada com silêncio. Sem a gravação em inglês, vai a em português. O site pede `pt` para quem lê em português e `en` para os demais. Texto original das falas: `docs/radio-falas-en.md`.

### Gerenciar as falas

Em `/owner/radio` → Falas do Byte. Os dados ficam na coleção `announcerClip` e os áudios no armazém, em `announcer/`. A mudança vale na próxima fala, sem publicar.

- Na primeira execução com a coleção vazia, as gravações de `assets/announcer/` são importadas sem reconverter; os textos vêm de `src/services/announcerSeed.ts`. Se o banco ou o armazém falharem, o locutor usa as do repositório.
- O áudio enviado (até 30 s) é convertido por `cutVoice`: formato da transmissão, -17 LUFS e um respiro antes e depois.
- Sem áudio em português, a fala não vai ao ar; sem o em inglês, vai a em português.
- Bipes, horas e minutos montam a hora certa: podem ser trocados, não excluídos.
- Editar o texto não muda a voz. Para gerar no ElevenLabs, use a voz "Byte" (modelo `eleven_v4`, começando com `[strong Bahian accent from Salvador, Brazilian radio host]`) e envie o arquivo pelo painel.
- `assets/announcer/` continua sendo a reserva: mudar um arquivo ali não altera o que já foi importado.

## Armazém

Bucket `radio`: `catalog.json` (no ar ou não, a lista, as escolhas de artista e o hash do token), `history.json`, `library.json`, `tracks/<id>.mp3` e `announcer/*.mp3`. Variáveis `RADIO_S3_*` no `.env.example`. Sem elas, `/radio/now` responde fora do ar e o admin responde 503.

## Agente da pasta

Envia da pasta do seu computador só o que foi liberado em `/owner/radio` → Pasta do computador (dá para marcar vários artistas de uma vez). Nunca remove nada sozinho.

```
bun run radio:agent "D:/Música"            # simulação: mostra o que faria
bun run radio:agent "D:/Música" --enviar
bun run radio:agent "D:/Música" --agendar     # envia agora e repete de hora em hora (Windows)
bun run radio:agent --desagendar
```

`--agendar` cria a tarefa `RadioAgente` no Agendador do Windows; a cada execução uma janela aparece por um instante (escondida, o Defender a trata como trojan). A última saída fica em `~/.radio-agente.log`.

Crie o token no admin; o agente pergunta por ele na primeira vez e guarda em `~/.radio-agente.json` (ou use `RADIO_AGENT_TOKEN`). `RADIO_AGENT_API` aponta para outra API. Precisa do `ffmpeg`. `bun run radio:agent:build` gera um executável em `dist/`, que roda sem o Bun (o `ffmpeg` pode ficar ao lado dele).

- **O que sobe:** artista liberado, ou que já toca na rádio e não foi bloqueado. Artista novo fica "sem escolha" e não sobe.
- **Sem duplicar:** compara o hash do arquivo e título + artista principal, sem acentos, "feat." ou "remaster". Versão ao vivo é outra música.
- **Sumiu da pasta:** a música continua na rádio e aparece no admin para o dono tirar ou manter. Tirada assim, volta se o arquivo voltar.
- **Removida no admin:** não sobe de novo (lista `removed` em `catalog.json`), até o dono usar "Permitir de novo" ou enviar pelo painel.
- **De fora:** arquivo com mais de 15 minutos, sem artista (nas tags ou como "Artista - Título"), ou ainda sendo copiado.
- O corte é feito no computador; a API recebe só o trecho, confere o formato (`src/utils/broadcastMp3.ts`) e reaplica as regras.
- Só o hash do token fica guardado (`catalog.json`); os artistas e os hashes da última leitura, em `library.json`.
- Ainda não faz: renomear junto com a pasta, separar álbum em um arquivo, movimentos de obras, capas e identificação por som (issue 52).

## Consumo

A aba Músicas mostra o espaço dos trechos e o áudio transmitido (agora, hoje e no mês). A contagem é só da rádio e fica em `usage.json`, gravada a cada minuto; um reinício perde no máximo o último.

## Carga em lote

```
bun run radio:import lista.json
```

`lista.json`: `[{ "file": "C:/...mp3", "title": "...", "artist": "...", "start": 60 }]`; `start` é opcional. Pula as repetidas. A API relê a lista quando a tela da rádio é aberta no admin.

## Testes

`bun test ./src/services/radio.test.ts ./src/services/radioRules.test.ts ./src/services/announcer.test.ts ./src/services/announcerService.test.ts ./src/agent`, com relógio e armazém de mentira.
