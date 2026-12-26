# Rádio ao vivo

A API transmite uma programação só: quem liga o som do site entra na música que já está tocando.

| Peça | Arquivo |
|---|---|
| Transmissão e programação | `src/services/radioStation.ts` |
| Locutor: o que dizer e quando | `src/services/announcer.ts`, áudios em `assets/announcer/` |
| Regras do admin e limite de ouvintes | `src/services/radioService.ts` |
| Corte, volume e conversão (ffmpeg) | `src/services/trackCutter.ts` |
| Armazém de objetos (S3) | `src/services/radioStore.ts` |
| Rotas | `src/controllers/radioController.ts`, `src/docs/paths/radio.yaml` |

## Como funciona

- A programação anda pelo relógio, com ou sem ouvintes. O áudio só é buscado no armazém enquanto alguém ouve.
- Cada rodada toca todas as músicas em ordem sorteada, sem repetir artista em seguida quando dá.
- O ouvinte recebe 5 segundos de folga para a rede oscilar sem engasgo. `GET /radio/now` já desconta esse atraso.
- Todo trecho tem o mesmo formato (MP3, 128 kbps constantes, 44,1 kHz, estéreo, sem cabeçalho): é o que permite emendar um no outro. Não grave no armazém um arquivo que não passou por `cutTrack`.
- `listeners`, em `/radio/now`, é o número de conexões abertas: a mesma pessoa em duas abas conta duas vezes.
- O estado fica na memória: a API precisa rodar em **uma instância só**. Reiniciar começa outra programação, e o site sintoniza de novo sozinho.
- Limites: 500 ouvintes ao todo (`MAX_LISTENERS`) e 5 por endereço. Cada ouvinte usa 128 kbps, cerca de 58 MB por hora; 500 juntos, 64 Mbps. Para ir além, aumente antes o limite de arquivos abertos do container (1024).

## Locutor

O Byte fala entre uma música e outra, em um intervalo sorteado de 8 a 14 minutos. `/radio/now` responde com `talking: true` e o nome dele no lugar da música.

- **Hora certa:** pelo menos 25 minutos entre uma e outra. É montada na hora com bipes, abertura, hora e minuto, no fuso de Salvador, já contando os 5 segundos de folga e a duração da abertura.
- **Outras falas:** sorteadas entre as que combinam com o horário e o dia (`LINES`), sem repetir as 12 últimas.
- Sem a pasta de áudios, a rádio toca só músicas.

**Fala nova:** gere no ElevenLabs com a voz "Byte" (modelo `eleven_v4`, começando com `[strong Bahian accent from Salvador, Brazilian radio host]`). Se gerar várias de uma vez, separe-as com `[long pause]` e corte nos silêncios. Converta para o formato da transmissão, ajustando o ganho para cerca de -17 LUFS:

```
ffmpeg -i fala.mp3 -af "highpass=f=80,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=140,volume=6dB,alimiter=limit=0.84:level=false,adelay=350:all=1,apad=pad_dur=0.6" -map_metadata -1 -ar 44100 -ac 2 -c:a libmp3lame -b:a 128k -reservoir 0 -write_xing 0 -id3v2_version 0 assets/announcer/nome-da-fala.mp3
```

Depois inclua o nome em `LINES`. O teste recusa arquivo faltando, sobrando ou em outro formato.

## Armazém

Bucket `radio`: `catalog.json` (no ar ou não, e a lista) e `tracks/<id>.mp3`. Variáveis `RADIO_S3_*` no `.env.example`. Sem elas, `/radio/now` responde fora do ar e o admin responde 503.

## Carga em lote

```
bun run radio:import lista.json
```

`lista.json`: `[{ "file": "C:/...mp3", "title": "...", "artist": "...", "start": 60 }]`; `start` é opcional. Pula as repetidas. A API relê a lista quando a tela da rádio é aberta no admin.

## Testes

`bun test ./src/services/radio.test.ts ./src/services/announcer.test.ts`, com relógio e armazém de mentira.
