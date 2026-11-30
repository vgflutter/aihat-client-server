# Unmatt Local

**Genera portafogli con strumenti, pesi e quantità concreti. Analizza, confronta e rivedi le proposte sul tuo computer.**

Unmatt Local riunisce client e server in un’applicazione desktop per macOS e Windows. L’archivio è locale; le elaborazioni AI e i dati finanziari usano le API configurate dall’utente. Non occorrono un account Unmatt, un database MongoDB o un server remoto.

![Panoramica di Unmatt Local](docs/images/dashboard.png)

## Stato

Prima versione **preview**. Il motore deriva da Unmatt e conserva le regole finanziarie, i controlli di fattibilità e la validazione delle proposte. Il software non esegue ordini sul broker. La valutazione normativa per i diversi usi è aperta: installazione locale e licenza open source non costituiscono un’esenzione automatica.

Le build preview sono destinate alla valutazione. macOS usa una firma **ad hoc completa e verificata**, senza certificato Apple Developer ID e senza notarizzazione. Windows non ha ancora una firma di distribuzione. Certificati, notarizzazione e aggiornamenti firmati devono essere completati prima della distribuzione stabile. Il menu di aggiornamento è predisposto, ma il percorso di aggiornamento firmato resta da verificare.

## Funzioni incluse

- Progetti separati, ciascuno con profilo investitore, universo e portafogli propri.
- Questionario originale e scoring deterministico del rischio.
- Creazione guidata: obiettivo, orizzonte, rischio, capitale, prelievi e preferenze.
- Generazione AI entro i vincoli del motore; controlli su concentrazione, coperture valutarie, quote intere, budget e liquidità residua.
- Importazione delle posizioni tramite ISIN, CSV, testo e PDF; estrazione visuale quando necessaria con il proprio account LLM.
- Analisi, esposizioni, X-Ray ETF, costi dei prodotti, performance e simulazione storica, con disponibilità dipendente dal fornitore dati.
- Versamenti, ribilanciamento e adattamenti guidati, conferma delle bozze e chat sul portafoglio.
- Confronto dei pesi tra proposte o con la revisione precedente.
- Universo globale iniziale: **168 strumenti, 35 categorie**, proveniente dalla selezione Unmatt; importazione ed esportazione tramite file JSON versionati.
- Archivio SQLite, revisioni delle proposte, backup cifrati con passphrase e ripristino con copia preventiva.

Academy, giornale, pubblicità, affiliazioni, directory broker, richieste al consulente, abbonamenti e avatar non fanno parte di questa distribuzione. Il gestore completo dell’universo è previsto nella fase due.

## Installazione desktop

Scarica gli installer preview dalla [pagina Releases](https://github.com/vgflutter/aihat-client-server/releases): `.dmg` per macOS Apple Silicon e `.exe` per Windows x64. Gli installer includono client, server e runtime; non serve installare Node.js. La preview macOS ha una firma ad hoc; non è ancora notarizzata da Apple.

La workflow `Build desktop`, avviabile manualmente o con un tag di versione, verifica e produce gli installer. I tag pubblicano una prerelease con checksum SHA-256. La pubblicazione di release firmate è una fase successiva. Non usare binari provenienti da altri siti.

La versione macOS 0.1.0 aveva una firma del bundle incompleta e poteva mostrare “è danneggiato e non può essere aperto”. Usa la **0.1.1 o successiva**. Ora la distribuzione verifica la firma dell'app e della copia contenuta nel DMG prima di pubblicare. L'avvio diretto di un eseguibile non sostituisce questo controllo.

La firma ad hoc controlla l'integrità ma non identifica uno sviluppatore approvato da Apple. Per le build non notarizzate macOS può ancora richiedere un'autorizzazione specifica per l'app; consulta la [guida Apple](https://support.apple.com/en-us/102445). Non è necessario disattivare Gatekeeper globalmente.

Apri Unmatt e vai in **Importazioni e API**:

1. Inserisci la chiave OpenAI. Unmatt sceglie automaticamente il modello per ciascuna funzione, secondo la logica originale: `gpt-5-mini` per profilo/chat/controllo tassi e `gpt-5.6-terra` per generazione, adattamento, ribilanciamento e diagnosi. Non è richiesta una scelta del modello.
2. Inserisci il token EODHD. Verifica che il piano copra gli strumenti e i dati necessari, inclusi fondamentali/composizioni quando richiesti.
3. Salva e verifica le connessioni. La verifica OpenAI controlla l’accesso a entrambi i modelli utilizzati; non garantisce credito disponibile o il successo delle future elaborazioni. La copertura EODHD dipende dal piano.
   In **Universo investibile → Aggiorna dati EODHD** puoi caricare i metadati dei fondi con il tuo account. I costi dei prodotti vengono inoltre aggiornati quando apri un portafoglio, se il fornitore li rende disponibili.
4. Completa il profilo investitore e crea o importa un portafoglio.

Se OpenAI risponde **HTTP 401**, la richiesta non è autenticata: controlla la chiave in Importazioni e API. La finestra del profilo distingue questo errore dal credito API esaurito, dai limiti temporanei, dai permessi e dai problemi di rete. Una chiave salvata non è necessariamente riconosciuta dal fornitore; usa **Verifica connessione**.

La prima generazione deve identificare e prezzare l’universo: può richiedere più tempo delle successive. L’app conserva una cache locale. Una proposta non valida non viene salvata come se fosse riuscita.

## Avvio dal codice

Requisiti di sviluppo: Node.js **22.13 o successivo** e npm. Le prove sono eseguite anche sul runtime Node incluso in Electron.

```sh
git clone https://github.com/vgflutter/aihat-client-server.git
cd aihat-client-server
npm ci
npm run build
npm start
```

`npm start` apre il browser sul server locale autenticato. Per la finestra desktop, dopo la build:

```sh
npm run desktop
```

Per generare l’installer sul sistema operativo corrente:

```sh
npm run dist
```

In sviluppo `npm run dev` avvia Next in modalità sviluppo. `UNMATT_DATA_DIR` permette di scegliere un archivio diverso; non aprire lo stesso archivio in due processi.

## Dati, credenziali e collegamenti esterni

- Progetti, profili, portafogli, universi, revisioni e cache restano nell’archivio SQLite locale.
- Il LLM riceve il contesto necessario alla richiesta, che può includere capitale, obiettivi, risposte del profilo, posizioni e candidati. EODHD riceve identificativi e richieste di mercato.
- Nessuna telemetria Unmatt o sincronizzazione automatica dei dati finanziari. Le verifiche degli aggiornamenti contattano GitHub.
- Nel desktop, la chiave di cifratura delle credenziali è protetta dal sistema operativo. Nell’avvio tramite Node/browser è conservata in un file locale con permessi restrittivi: la protezione dipende anche dall’account e dal disco del computer.
- Il database locale non è cifrato integralmente. Usa le protezioni dell’account e la cifratura del disco per i dati sul dispositivo. I backup esportati sono cifrati AES-256-GCM con chiave derivata dalla passphrase.
- Le credenziali API sono escluse dai backup e dai pacchetti dell’universo. Dopo il trasferimento su un altro computer si riconfigurano dall’app.

Il desktop usa la directory applicativa del sistema; l’avvio Node/browser usa per impostazione predefinita `~/.unmatt`. Sono archivi distinti. I backup permettono di trasferirli senza copiare le credenziali.

## Progetti e uso professionale

Più progetti su un computer sono contesti di lavoro di **un singolo operatore**. Non equivalgono a un’installazione aziendale con utenti simultanei, ruoli, autorizzazioni e amministrazione centrale. Il server è limitato a `127.0.0.1`; non pubblicarlo in rete tramite reverse proxy.

## Verifiche

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e
```

I test ordinari non usano provider a pagamento. Una verifica reale opt-in, con dati sintetici e credenziali lette soltanto in memoria da un file già presente, è disponibile con:

```sh
UNMATT_LIVE_ENV=/percorso/al/file-privato.env npm run test:live
```

Questo comando esegue richieste reali e può comportare costi. Il file deve contenere `OPENAI_API_KEY` ed `EODHD_API_TOKEN`; non aggiungerlo al repository.

Vedi [architettura e differenze dal prodotto originale](docs/ARCHITECTURE.md), [formato dell’universo](docs/UNIVERSE.md) e [verifiche della preview](docs/VERIFICATION.md).

## Licenza

Codice Unmatt Local: AGPL-3.0-only, salvo componenti di terzi con proprie licenze. Vedi [LICENSE](LICENSE) e [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). I dati di mercato conservano le condizioni del rispettivo fornitore.
