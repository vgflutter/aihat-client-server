export type UiLocale = "it" | "en";

export const UI_LOCALE_COOKIE = "unmatt.uiLocale";
export const UI_LOCALE_STORAGE_KEY = "unmatt.uiLocale";

export function normalizeUiLocale(value: unknown): UiLocale {
  const text = String(value ?? "").toLowerCase();
  if (text === "it" || text.startsWith("it-")) return "it";
  if (text === "en" || text.startsWith("en-")) return "en";
  return "en";
}

export function localeFromAcceptLanguage(value: string | null | undefined): UiLocale {
  if (!value) return "en";
  const first = value.split(",")[0]?.trim();
  return normalizeUiLocale(first);
}

const UI_COPY = {
  it: {
    onboardingChoice: {
      eyebrow: "Il tuo prossimo passo",
      welcome: {
        title: "Il tuo portafoglio.",
        accent: "A modo tuo.",
        description: "Iniziamo da te e dai tuoi obiettivi. Come preferisci rispondere?",
      },
      profile: {
        title: "Il tuo profilo.",
        accent: "A modo tuo.",
        description: "Obiettivi, esperienza e rischio. Scegli come raccontarceli.",
      },
      portfolio: {
        title: "Il tuo profilo è pronto.",
        accent: "Ora costruiamo.",
        description: "Definiamo insieme il portafoglio che hai in mente.",
      },
      manualDescription: "Partiamo dai tuoi obiettivi, una domanda alla volta.",
      journeyLabel: "Il tuo percorso",
      profileStep: "Il tuo profilo",
      portfolioStep: "Il tuo portafoglio",
      completed: "Completato",
      profileComplete: "Profilo completato",
      avatar: {
        label: "Con l’avatar",
        title: "Parliamone.",
        description: "L’avatar ti fa le domande. Tu rispondi a voce, con parole tue.",
        action: "Inizia con l’avatar",
        note: "Il microfono si attiva solo quando scegli tu.",
        preview: "Ti ascolto, iniziamo da te.",
      },
      questionnaire: {
        label: "Con il questionario",
        title: "Un passo alla volta.",
        description: "Leggi le domande e scegli le risposte. Con il tempo che ti serve.",
        action: "Inizia il questionario",
        note: "Bastano pochi clic, nessun microfono.",
        previewLabel: "I tuoi obiettivi",
        previewQuestion: "Cosa conta di più per te?",
        previewAnswer: "Far crescere il mio capitale",
      },
      preparing: "Preparazione…",
      resume: "Riprendi il questionario",
      continueAvatar: "Continua con l’avatar",
      useQuestionnaire: "Preferisco il questionario",
      reviewNote: "Puoi rivedere tutte le risposte prima di confermare.",
      unavailable: "L’avatar non è disponibile al momento. Riprova o continua con il questionario.",
      reviewProfile: "Controlla le risposte prima di confermare il tuo profilo.",
      reviewRiskDraft: "Risposte raccolte con l’avatar. Controlla il riepilogo e salva il profilo per applicarle.",
      reviewPortfolioDraft: "Risposte raccolte con l’avatar. Controllale prima di proseguire o generare il portafoglio.",
      abandoned: "Hai interrotto il percorso con l’avatar. Nessuna risposta è stata applicata. Puoi ricominciare oppure scegliere il questionario.",
      reviewAllEquity: "Hai richiesto un portafoglio interamente azionario. Conferma la scelta con il controllo dedicato qui sotto per proseguire.",
    },
    common: {
      languageNames: {
        it: "Italiano",
        en: "Inglese",
      },
      menu: "Menu",
      logout: "Logout",
    },
    language: {
      label: "Lingua",
      ariaLabel: "Lingua generale",
      saved: "Lingua aggiornata.",
      saving: "Salvataggio...",
    },
    pwaInstall: {
      eyebrow: "Installa l'app",
      title: "Aggiungila alla Home del telefono.",
      browserPrompt: "Il browser puo aprire il prompt di installazione.",
      iosManual: "Su iPhone l'installazione resta manuale da Safari.",
      chromeMenu: "Se Chrome non apre il popup, usa il menu del browser.",
      needsEnvironment:
        "Serve HTTPS e supporto service worker per installarla.",
      closeLabel: "Chiudi suggerimento installazione",
      install: "Installa app",
      later: "Tra 24h",
      hideForever: "Non mostrarlo piu",
      reminder: "Promemoria ogni 24h",
      iosHintPrefix: "Su iPhone: apri",
      share: "Condividi",
      addHome: "Aggiungi a Home",
      iosHintMiddle: "e scegli",
      androidHintPrefix: "Su Android: apri il menu",
      androidInlinePrefix:
        "Su Android: se Chrome non mostra il popup subito, apri il menu",
      androidHintMiddle: "e scegli",
      androidHintOr: "oppure",
      addHomeScreen: "Aggiungi a schermata Home",
      pwaCheck: "Controllo PWA:",
      serviceWorker: "Service Worker",
      ok: "ok",
      no: "no",
      androidHttps:
        "Su Android, per installare serve https://www.unmatt.com.",
    },
    nav: {
      eyebrow: "Navigazione",
      allSections: "Tutte le sezioni",
      mobileSubtitle: "Navigazione completa mobile",
      openMenu: "Apri menu",
      closeMenu: "Chiudi menu",
      lockedPortfolioTitle: "Sbloccato dopo il profilo investitore",
      tagline: "Capire, costruire, decidere.",
      items: {
        dashboard: "Dashboard",
        investor: "Profilo investitore",
        portfolio: "Portafoglio",
        academy: "Academy",
        expert: "Esperto",
        macro: "Scenario",
        ideas: "Idee",
        brokers: "Brokers",
        account: "Account",
      },
      pageHeaders: {
        dashboard: {
          title: "Dashboard",
          subtitle: "Una vista chiara dei prossimi passi e dei contenuti utili.",
        },
        investor: {
          title: "Profilo investitore",
          subtitle: "Obiettivi, orizzonte e rapporto con il rischio in un solo percorso.",
        },
        portfolio: {
          title: "Portafoglio",
          subtitle: "Costruzione, import e analisi dentro lo stesso ambiente.",
        },
        academy: {
          title: "Academy",
          subtitle: "Lezioni, quiz e badge con lo stesso schema di navigazione interno.",
        },
        expert: {
          title: "Esperto",
          subtitle: "Richieste di revisione umana e report sul tuo caso.",
        },
        macro: {
          title: "Scenario",
          subtitle:
            "Notizie, tassi e segnali macro per leggere ciò che sta muovendo i mercati.",
        },
        ideas: {
          title: "Idee",
          subtitle: "Segnali settimanali da osservare, con fonti e risultati verificabili.",
        },
        brokers: {
          title: "Costi broker",
          subtitle: "Confronta costi e caratteristiche senza uscire dal flusso interno.",
        },
        account: {
          title: "Account",
          subtitle: "Profilo, preferenze e sicurezza sempre nello stesso frame.",
        },
      },
    },
    accountMenu: {
      title: "Area personale",
      subtitle: "Profilo, sicurezza e supporto",
      profile: "Profilo",
      security: "Sicurezza e password",
      support: "Supporto",
      account: "Account",
    },
    accountPreferences: {
      title: "Preferenze lingua",
      intro:
        "Qui scegli la lingua generale di Unmatt: interfaccia, proposta di portafoglio e testi generati.",
      contentEyebrow: "Lingua generale",
      contentBody:
        "La stessa scelta viene usata sia per il sito sia per le spiegazioni generate dall'AI.",
      save: "Salva preferenze",
      saving: "Salvataggio...",
      saved: "Preferenze lingua salvate.",
      saveError: "Impossibile salvare le preferenze.",
      networkError: "Errore di rete. Riprova.",
    },
    accountPage: {
      eyebrow: "Account",
      title: "Profilo utente",
      intro:
        "Qui trovi i dati del tuo account, il tuo livello attuale e le opzioni di piano.",
      loadError: "Impossibile caricare account.",
      missingUser: "Utente non trovato.",
      fields: {
        email: "Email",
        plan: "Piano",
        planPremium: "Premium",
        planFree: "Gratuito",
        createdAt: "Creato il",
        lastLoginAt: "Ultimo accesso",
        lastProvider: "Provider ultimo login",
        lastProviderAccountId: "Provider account id",
      },
      knowledge: {
        eyebrow: "Badge conoscenza finanziaria",
        level: "Livello",
      },
      premium: {
        title: "Upgrade a Premium",
        intro:
          "Più portafogli, analisi avanzate e strumenti per seguire le tue strategie.",
        monthlyTitle: "Premium Mensile",
        monthlySubtitle: "Addebito ogni mese",
        yearlyTitle: "Premium Annuale",
        yearlySubtitle: "Addebito unico annuale",
        cta: "Richiedi Premium",
        activeCta: "Già attivo",
        alreadyPremium: "Il tuo account è già Premium.",
        pendingPayment:
          "I prezzi mostrati sono indicativi; l’attivazione commerciale sarà disponibile prossimamente.",
      },
    },
    accountSecurity: {
      eyebrow: "Sicurezza e password",
      title: "Proteggi l'accesso al tuo account",
      intro:
        "Qui prepariamo l'area da cui potrai aggiornare password, verificare il metodo di accesso e gestire i controlli di sicurezza. La struttura è pronta; il collegamento reale al backend arriverà nel passaggio successivo.",
      passwordEyebrow: "Cambio password",
      passwordTitle: "Area pronta, attivazione al prossimo step",
      passwordBody:
        "Il flusso sarà collegato qui: per ora mostriamo già come sarà organizzata la sezione, così il percorso resta chiaro.",
      currentPassword: "Password attuale",
      currentPasswordPlaceholder: "Inserisci la password attuale",
      newPassword: "Nuova password",
      newPasswordPlaceholder: "Scegli una nuova password",
      confirmPassword: "Conferma nuova password",
      confirmPasswordPlaceholder: "Ripeti la nuova password",
      updatePassword: "Aggiorna password",
      backendPending: "Collegamento backend in arrivo",
      panels: {
        accessMethod: {
          title: "Metodo di accesso",
          body:
            "Qui mostreremo il provider con cui accedi oggi e, se necessario, il percorso per aggiornare la password o passare a un accesso diverso.",
        },
        tips: {
          title: "Consigli di sicurezza",
          body:
            "Usa una password unica, lunga e non condivisa. Se hai dubbi sull'accesso, cambia password appena il flusso sarà attivo.",
        },
        support: {
          title: "Supporto",
          body:
            "Se hai perso l'accesso o hai un dubbio urgente, per ora puoi passare dalla pagina Supporto e contattarci direttamente.",
        },
      },
    },
    supportPage: {
      title: "Hai bisogno di aiuto?",
      intro:
        "Se hai dubbi sul tuo account, sul profilo investitore, sul portafoglio o sull'uso della piattaforma, puoi scriverci direttamente via email.",
      emailEyebrow: "Email di contatto",
      emailBody:
        "Ti rispondiamo appena possibile. Se ci scrivi, prova a indicare in modo semplice il punto in cui ti sei fermato o il dubbio che vuoi chiarire.",
      whatsappEyebrow: "WhatsApp supporto",
      whatsappCta: "Scrivi su WhatsApp",
      whatsappBody:
        "Se preferisci un contatto più diretto, puoi anche scriverci su WhatsApp.",
      feedback: {
        eyebrow: "Aiutaci a migliorare",
        title: "Segnala un bug o proponi una funzione",
        body:
          "Unmatt è un progetto giovane e in continua evoluzione. Le segnalazioni di problemi e le richieste di nuove funzionalità ci aiutano a capire cosa migliorare: ogni messaggio viene letto dal team.",
        typeLabel: "Tipo di richiesta",
        typeBug: "Segnalazione bug",
        typeFeature: "Richiesta funzionalità",
        typeOther: "Altro",
        subjectLabel: "Oggetto",
        subjectPlaceholder: "Descrivi il punto in poche parole",
        messageLabel: "Dettagli",
        messagePlaceholder:
          "Raccontaci cosa è successo o cosa vorresti poter fare...",
        send: "Invia a Unmatt",
        sending: "Invio in corso...",
        success: "Grazie. Il messaggio è arrivato al team Unmatt.",
        error:
          "Non siamo riusciti a inviare il messaggio. Riprova o usa l'email qui sopra.",
      },
    },
    offlinePage: {
      badge: "Offline",
      title: "Nessuna connessione disponibile",
      body:
        "L'app e alcune risorse statiche restano disponibili, ma questa pagina richiede rete per caricare i dati più recenti. Riprova quando la connessione torna disponibile.",
      home: "Torna alla home",
      retry: "Riprova ora",
    },
    verifyEmail: {
      title: "Verifica email",
      fallbackBody: "Verifica in corso...",
      fallbackBox: "Un attimo...",
      body: "Stiamo confermando il tuo indirizzo email.",
      loading: "Verifica in corso...",
      invalidLink: "Link non valido.",
      invalidToken: "Token non valido o scaduto.",
      success: "Email verificata! Ora puoi accedere.",
      networkError: "Errore di rete. Riprova.",
      login: "Vai al login",
      retry: "Riprova",
      consumed:
        "Se hai aperto il link più volte, potrebbe essere già stato consumato.",
    },
    resetPassword: {
      title: "Reimposta password",
      fallbackBody: "Preparazione del reset...",
      fallbackBox: "Un attimo...",
      body: "Scegli una nuova password per tornare ad accedere al tuo account.",
      invalidLink: "Link non valido.",
      newPassword: "Nuova password",
      confirmPassword: "Conferma password",
      passwordPlaceholder: "Almeno 8 caratteri",
      submit: "Aggiorna password",
      submitting: "Aggiornamento...",
      showPassword: "Mostra password",
      hidePassword: "Nascondi password",
      success: "Password aggiornata. Ora puoi accedere.",
      login: "Vai al login",
      retry: "Riprova",
      errors: {
        password: "La password deve avere almeno 8 caratteri.",
        mismatch: "Le password non coincidono.",
        network: "Errore di rete. Riprova.",
        failed: "Non sono riuscito ad aggiornare la password.",
      },
      consumed:
        "Il link resta valido per un solo utilizzo. Se è scaduto, richiedine uno nuovo dal login.",
    },
    devEmailPreview: {
      eyebrow: "Preview email",
      description: "Route di preview locale del template di conferma email.",
      iframeTitle: "Preview email conferma",
    },
    landing: {
      navLinks: [
        { href: "#come-funziona", label: "Come funziona" },
        { href: "#funzionalita", label: "Funzionalità" },
        { href: "/editoriale", label: "Il giornale" },
        { href: "#faq", label: "FAQ" },
      ],
      nav: {
        login: "Accedi",
        start: "Inizia ora",
      },
      publicHeader: {
        tagline:
          "Unmatt: ti aiuta a capire, costruire una proposta e decidere con piu serenita.",
        discover: "Scopri le funzioni",
        features: "Funzioni",
        transparency: "Trasparenza",
        teams: "Per team",
        faq: "FAQ",
        start: "Inizia ora",
      },
      hero: {
        eyebrow: "Formazione guidata + proposta spiegata",
        titleLine1: "Capire con calma,",
        titleAccent: "scegliere meglio.",
        copy:
          "Academy, profilo investitore, contesto macro aggiornato e oltre 250 asset selezionati: Unmatt ti accompagna dalle prime domande a una proposta chiara. La decisione finale resta sempre tua.",
        loginTitle: "Bentornato",
        loginCopy: "Accedi per costruire, rileggere e decidere con più calma.",
      },
      heroSteps: ["Impara", "Costruisci", "Decidi"],
      heroStats: [
        { value: "+250", label: "Asset selezionati", tone: "green" },
        { value: "100%", label: "Trasparenza", tone: "text" },
        { value: "0", label: "Decisioni automatiche", tone: "blue" },
      ],
      universe: {
        title: "Un universo.",
        titleAccent: "Molte possibilità.",
        copy:
          "Ogni punto rappresenta uno strumento disponibile. Esplora le aree che Unmatt organizza e confronta prima di costruire una proposta.",
        activeAssets: "strumenti selezionati",
        activeAssetsDescription:
          "Dalla protezione del capitale alle opportunità di crescita più dinamiche.",
        loading: "Caricamento dell’universo…",
        unavailable: "L’universo non è disponibile in questo momento.",
        retry: "Riprova",
        detailLabel: "Area selezionata",
        detailClose: "Chiudi dettaglio",
        cta: "Costruisci la tua proposta",
        classLabels: {
          equity: "Azioni",
          bonds: "Obbligazioni",
          cash: "Monetario",
          commodities: "Materie prime",
          crypto: "Crypto",
          alternatives: "Alternativi",
        },
        classDescriptions: {
          equity:
            "Strumenti orientati alla crescita e alla partecipazione ai mercati azionari.",
          bonds:
            "Soluzioni obbligazionarie con ruoli diversi per stabilità, reddito e durata.",
          cash:
            "Strumenti monetari investiti per esigenze di breve periodo e stabilità.",
          commodities:
            "Esposizioni a materie prime utilizzate per diversificare scenari e fonti di rischio.",
          crypto:
            "Esposizioni satellitari ad alta volatilità, considerate solo nei contesti compatibili.",
          alternatives:
            "Strumenti con caratteristiche trasversali o ruoli complementari nella costruzione.",
        },
      },
      portfolioShowcase: {
        eyebrow: "Esempi reali, identità protette",
        title: "Portafogli diversi. Scelte diverse.",
        copy:
          "Una selezione variabile di portafogli realmente costruiti con Unmatt, scelta per mostrare approcci e composizioni differenti.",
        privacy:
          "Le composizioni sono arrotondate e completamente anonimizzate. Non mostriamo capitale, strumenti, date o dati personali.",
        exampleLabel: "Esempio",
        styleLabels: {
          defensive: "Difensivo",
          balanced: "Bilanciato",
          balanced_growth: "Crescita bilanciata",
          growth: "Orientato alla crescita",
        },
        objectiveLabels: {
          capital_preservation: "Protezione capitale",
          moderate_growth: "Crescita bilanciata",
          long_term_growth: "Crescita orientata all’azionario",
          income: "Entrate periodiche",
          liquidity_parking: "Capitale temporaneo",
          mixed_or_unsure: "Obiettivi bilanciati",
        },
        horizonLabels: {
          lt_12m: "Meno di 1 anno",
          "1_3y": "1–3 anni",
          "3_7y": "3–7 anni",
          gt_7y: "Oltre 7 anni",
        },
        allocationLabels: {
          equities: "Azioni",
          bonds: "Obbligazioni",
          cash: "Monetario",
          commodities: "Materie prime",
          crypto: "Crypto",
        },
      },
      trustItems: [
        { emoji: "🔒", title: "Privacy & controllo", text: "sei tu a guidare" },
        { emoji: "📊", title: "Contesto aggiornato", text: "scenario aggiornato" },
        {
          emoji: "✅",
          title: "Nessuna decisione automatica",
          text: "sempre la tua scelta",
        },
        { emoji: "📚", title: "Academy integrata", text: "impara prima di agire" },
      ],
      how: {
        label: "Come funziona",
        title: "Un percorso chiaro,",
        titleAccent: "davvero per tutti.",
        copy:
          "Non devi sapere già tutto. Devi solo poter capire con chiarezza il passo successivo.",
      },
      howSteps: [
        {
          icon: "graduation",
          title: "Impara con Academy",
          desc:
            "Lezioni brevi su rischio, mercati, ETF e strategie. Ti preparano senza dare nulla per scontato.",
        },
        {
          icon: "clipboard",
          title: "Definisci il profilo",
          desc:
            "Orizzonte, obiettivi e tolleranza al rischio diventano la base della proposta.",
        },
        {
          icon: "compass",
          title: "Costruisci la proposta",
          desc:
            "Il sistema legge il contesto e lavora dentro un universo investibile ordinato.",
        },
        {
          icon: "target",
          title: "Decidi tu",
          desc:
            "Ogni scelta viene spiegata. Decidi solo se la proposta ti convince davvero.",
        },
      ],
      features: {
        label: "Funzionalità",
        title: "Tutto quello che serve per investire con consapevolezza.",
        text:
          "Formazione, analisi e proposta convivono in un flusso unico, senza saltare i passaggi importanti.",
      },
      featureCards: [
        {
          icon: "graduation",
          title: "Academy",
          desc:
            "Moduli formativi su investimenti, rischio, mercati e strategie, con progressi e badge.",
          points: ["Lezioni brevi", "Esempi concreti", "Percorso progressivo"],
          tone: "purple",
        },
        {
          icon: "chart",
          title: "Profilo + proposta",
          desc:
            "Le tue risposte diventano una proposta coerente con motivazioni, rischi e alternative.",
          points: ["+250 asset selezionati", "Trade-off chiari", "Decisione consapevole"],
          tone: "blue",
        },
        {
          icon: "globe",
          title: "Contesto macro",
          desc:
            "Tassi, inflazione e scenario di mercato vengono tradotti in segnali semplici.",
          points: ["Aggiornato nel tempo", "Segnali leggibili", "Collegato alla proposta"],
          tone: "green",
        },
      ],
      observatory: {
        label: "Osservatorio Unmatt",
        title: "Capire cosa succede,",
        titleAccent: "prima di decidere.",
        copy:
          "Scenario macro, guide essenziali e metodo editoriale convivono in uno spazio pubblico. Per distinguere i segnali dal rumore prima di collegarli al tuo portafoglio.",
        scenarioEyebrow: "Scenario corrente",
        scenarioFallbackTitle: "Una lettura ordinata dei mercati",
        scenarioFallbackBody:
          "Crescita, inflazione, tassi e liquidità tradotti in una mappa leggibile, con rischi e condizioni da monitorare.",
        scenarioCta: "Leggi lo Scenario",
        guideEyebrow: "Guida essenziale",
        guideTitle: "Diversificare non significa avere tante righe",
        guideBody:
          "Impara a riconoscere le concentrazioni nascoste e le vere fonti di rischio.",
        guideCta: "Apri la guida",
        methodEyebrow: "Il nostro metodo",
        methodTitle: "Dati, ipotesi e limiti restano separati",
        methodBody:
          "Mostriamo le fonti, dichiariamo l’incertezza e distinguiamo il contesto generale dalla valutazione personale.",
        methodCta: "Scopri il metodo",
        allCta: "Entra nell’Osservatorio",
      },
      why: {
        label: "Perché Unmatt",
        title: "Non lasciare i soldi",
        titleAccent: "sotto al materasso.",
        visualTitle: "Potere d'acquisto nel tempo · inflazione 2,5% a/a",
        note: "Proiezione a 10 anni. Solo a scopo illustrativo.",
      },
      bars: [
        { height: "90px", opacity: 0.85, tone: "green", label: "Portafoglio" },
        { height: "63px", opacity: 0.7, tone: "blue", label: "Liquidità" },
        { height: "44px", opacity: 0.7, tone: "amber", label: "C/C" },
        { height: "28px", opacity: 0.7, tone: "rose", label: "Fermo" },
      ],
      metrics: [
        { value: "+47%", label: "Portafoglio diversificato", tone: "green" },
        { value: "-22%", label: "Potere d'acquisto se fermo", tone: "rose" },
        { value: "2,5%", label: "Inflazione media UE", tone: "text" },
      ],
      reasons: [
        {
          emoji: "🔍",
          title: "Trasparenza totale",
          desc:
            "Ogni proposta è accompagnata da spiegazioni su perché ogni asset è stato scelto, quali rischi comporta e quali alternative esistono.",
        },
        {
          emoji: "🛡️",
          title: "Onestà sui rischi",
          desc:
            "Rischi sempre evidenziati, limiti chiari e nessuna promessa irrealistica. Unmatt ti dice anche quando non è il momento di muoversi.",
        },
        {
          emoji: "🎯",
          title: "La decisione è tua",
          desc:
            "Unmatt accompagna, non spinge. Puoi cambiare vincoli, confrontare scenari e arrivare alla proposta solo quando ti senti pronto.",
        },
      ],
      faq: {
        label: "FAQ",
        title: "Domande frequenti.",
      },
      faqs: [
        {
          q: "Unmatt decide al posto mio?",
          a:
            "No. Unmatt ti aiuta a capire e costruisce una proposta, ma non prende decisioni al posto tuo e non esegue nulla in automatico.",
        },
        {
          q: "Da dove arriva la proposta di portafoglio?",
          a:
            "Nasce da obiettivi, orizzonte, rischio e vincoli. Poi combina contesto macro e universo investibile per costruire una proposta coerente e spiegata.",
        },
        {
          q: "Serve già conoscere la finanza?",
          a:
            "No. Academy ed esempi concreti ti accompagnano passo dopo passo, anche se parti da zero.",
        },
        {
          q: "Posso modificare il percorso?",
          a: "Sì. Puoi aggiornare preferenze, vincoli e profilo quando vuoi.",
        },
      ],
      cta: {
        title: "Inizia il tuo percorso oggi.",
        copy:
          "Parti dall'Academy, costruisci il profilo e arriva alla proposta quando ti senti pronto.",
        login: "Accedi",
        createAccount: "Crea account",
      },
      footerLinks: [
        { href: "/editoriale/approfondimenti", label: "Approfondimenti" },
        { href: "/editoriale/scenari", label: "Scenario" },
        { href: "/editoriale/guide", label: "Guide" },
        { href: "/editoriale/metodo", label: "Metodo" },
        { href: "/editoriale/privacy", label: "Privacy" },
        { href: "/editoriale/disclaimer", label: "Disclaimer" },
        { href: "#faq", label: "FAQ" },
      ],
      footerRights: "2026 Unmatt. Tutti i diritti riservati.",
    },
    loginCard: {
      signinTitle: "Bentornato!",
      signupTitle: "Crea account",
      signinSubtitle: "Accedi per gestire il tuo portafoglio intelligente.",
      signupSubtitle:
        "Crea un account con email e password. Ti mandiamo una verifica via email.",
      createAccount: "Crea account",
      signIn: "Accedi",
      emailLabel: "EMAIL",
      emailPlaceholder: "tua@email.com",
      passwordLabel: "PASSWORD",
      forgotPassword: "Dimenticata?",
      hidePassword: "Nascondi password",
      showPassword: "Mostra password",
      wait: "Attendi...",
      enterDashboard: "Entra nella dashboard ->",
      createAccountCta: "Crea account ->",
      divider: "oppure continua con",
      noAccount: "Non hai un account? ",
      alreadyAccount: "Hai già un account? Accedi",
      disclaimer:
        "Unmatt accompagna, non spinge. La proposta va letta e valutata solo se la riconosci come coerente con i tuoi obiettivi.",
      errors: {
        email: "Inserisci un'email valida.",
        password: "La password deve avere almeno 8 caratteri.",
        registration: "Registrazione fallita.",
        credentials: "Email o password non corretti.",
        network: "Errore di rete. Riprova.",
        forgotEmail: "Inserisci prima la tua email.",
      },
      messages: {
        accountCreated:
          "Account creato! Ti abbiamo inviato un'email di verifica: aprila e attiva l'account.",
        resetSent:
          "Se l'email esiste, ti abbiamo inviato un link per reimpostare la password.",
      },
    },
    dashboard: {
      greeting: {
        prefix: "Buongiorno",
        updatedToday: "Aggiornato oggi",
      },
      actions: {
        newProposal: "Nuova Proposta",
        edit: "Modifica",
        open: "Apri",
        go: "Vai",
      },
      support: {
        title: "Esperto",
        body:
          "Invia una domanda sul tuo portafoglio a un esperto affiliato a Unmatt. Con Premium puoi richiedere anche una telefonata ogni 6 mesi.",
        cta: "Parla con un esperto",
      },
      guided: {
        eyebrow: "Percorso guidato",
        title: "Profilo e portafoglio restano il centro del flusso.",
        body:
          "Qui il percorso principale e in due passaggi: prima definisci il tuo profilo investitore, poi costruisci o aggiorni il portafoglio. Academy resta utile, ma separata dal flusso operativo.",
        flowProfile: "Profilo",
        flowPortfolio: "Portafoglio",
        firstStep: "Primo passaggio",
        secondStep: "Secondo passaggio",
        secondStepWaiting: "Secondo passaggio (in attesa)",
        profileTitle: "Profilo investitore",
        profileDescription:
          "Definisci obiettivi, orizzonte e propensione al rischio. E il passaggio che da contesto alla proposta e rende leggibile tutto il resto.",
        portfolioTitle: "Portafoglio",
        portfolioDescription:
          "Scegli struttura e preferenze per ottenere una proposta chiara e leggibile.",
        review: "Rivedi percorso",
        start: "Inizia",
        completeInvestorFirst: "Completa prima l'investitore",
        viewProposal: "Vedi proposta",
        profileHint: "~ 2 minuti",
        portfolioHint: "~ 3 minuti",
        lockedHint: "Sbloccato dopo il profilo",
        profileCompletedMissing:
          "Profilo completato, ma il riepilogo del rischio non e ancora disponibile.",
        profileLockedInfo:
          "Completa questo passaggio per sbloccare la costruzione del portafoglio con una base piu coerente.",
        portfolioCompletedMissing:
          "Portafoglio completato, ma il riepilogo della proposta non e ancora disponibile.",
      },
      legacy: {
        step: "Step",
        performance: {
          eyebrow: "Capitale al lavoro",
          title: "Come sta andando il tuo portafoglio",
          bodyActive:
            "Qui vedi quanto hai investito, quanto vale oggi il portafoglio e la differenza maturata finora. Se vuoi leggere l'andamento nel tempo o i singoli strumenti, trovi tutto nel tab Performance.",
          bodyEmpty:
            "Quando avrai creato il tuo portafoglio, qui vedrai subito i numeri chiave della performance. Il dettaglio completo comparira poi nel tab Performance del portafoglio.",
          quickTitle: "Lettura rapida",
          quickBody:
            "Il confronto e tra il capitale investito e il valore attuale del portafoglio. Il rendimento mostra la variazione maturata finora, non una previsione futura.",
          pnl: "Guadagno / perdita attuale",
          holdingsRead: "Strumenti letti",
          coverage: "Copertura",
          coverageUnavailable: "Copertura non disponibile",
          deepDiveTitle: "Vuoi capire anche come ci sei arrivato?",
          deepDiveBody:
            "Apri il tab Performance per vedere andamento nel tempo, crescita storica e dettaglio per singolo strumento.",
          deepDiveCta: "Approfondisci la performance",
          emptyTitle:
            "Qui vedrai il riepilogo rapido del capitale appena il portafoglio sara pronto",
          emptyBody:
            "Quando creerai il tuo portafoglio, qui troverai investito, valore attuale e rendimento. Il dettaglio completo sara nel tab Performance del portafoglio.",
        },
        overviewHero: {
          headline: "Tutto quello che conta, in un percorso piu chiaro.",
          body:
            "Parti dal profilo investitore, costruisci una proposta coerente con i tuoi obiettivi e segui il portafoglio nel tempo. Meno rumore, piu contesto per capire cosa stai facendo.",
          reviewProfile: "Rivedi il profilo",
          completeProfile: "Completa il profilo",
          openAcademy: "Apri Academy",
          goPortfolio: "Vai al portafoglio",
          performanceActive: "Performance disponibile nel portafoglio",
          performanceReady:
            "Performance pronta appena il portafoglio sara completato",
        },
        statusOverview: {
          riskTitle: "Profilo rischio",
          riskLocked:
            "Completa il profilo per vedere qui il riepilogo del tuo livello di rischio.",
          riskMissing: "Il riepilogo del rischio non e ancora disponibile.",
        },
        riskProfileSummary: {
          title: "Profilo rischio",
          score: "Score attuale",
          activeBand: "Fascia attiva",
          position: "Posizione",
          scoreAria: "Score rischio",
          scoreOutOf: "su 100",
          buckets: {
            conservative: "Conservativo",
            moderate: "Moderato",
            balanced: "Bilanciato",
            dynamic: "Dinamico",
            aggressive: "Aggressivo",
          },
        },
        academyTrack: {
          eyebrow: "Percorso autonomo",
          title: "Academy e badge conoscenza",
          body:
            "Uno spazio dedicato per capire meglio gli investimenti, imparare con piu calma e far crescere il tuo badge.",
          available: "Sempre disponibile",
          finalBody:
            "Puoi usarla in qualsiasi momento, prima o dopo la proposta, per approfondire i concetti con piu chiarezza.",
          cta: "Vai in Academy",
          knowledgeBadge: "Livello Academy",
          level: "Livello",
        },
        portfolioSummary: {
          fallback:
            "Proposta salvata. Apri per vedere i dettagli.",
          updatedPrefix: "Aggiornato",
          saved: "Salvato",
        },
      },
      overview: {
        badge: "Cabina di regia",
        profileTitle: "Profilo investitore",
        portfolioTitle: "Portafoglio",
        knowledgeTitle: "Badge conoscenza",
        statusTitle: "Stato attuale",
        statusHeadline: "Tutto sotto controllo",
      },
      introFacts: {
        keyNumbers: {
          title: "Numeri chiave",
          note: "Investito, valore attuale e rendimento in un colpo d'occhio.",
        },
        coverage: {
          title: "Copertura",
          note:
            "Per sapere quanta parte del portafoglio e letta correttamente.",
        },
        performanceTab: {
          title: "Tab Performance",
          note:
            "Per entrare in andamento, crescita e strumenti solo quando serve.",
        },
      },
      profile: {
        title: "Profilo Investitore",
        updatedAt: "Aggiornato il",
        updated: "Profilo aggiornato",
        missing:
          "Completa il profilo investitore per vedere qui il tuo posizionamento di rischio.",
        labels: {
          incomeStability: "Stabilità reddito",
          emergencyReserve: "Riserva emergenza",
          maxTemporaryLoss: "Perdita massima",
          riskTolerance: "Tolleranza vol.",
        },
        answers: {
          incomeStability: {
            stable: "Stabile",
            mostly_stable: "Abbastanza stabile",
            variable: "Variabile",
            unstable: "Instabile o incerto",
          },
          emergencyReserve: {
            over_12_months: "Oltre 12 mesi",
            six_to_twelve_months: "6-12 mesi",
            three_to_six_months: "3-6 mesi",
            under_three_months: "Meno di 3 mesi",
            none: "Nessuna",
          },
          maxTemporaryLoss: {
            loss_5: "-5%",
            loss_10: "-10%",
            loss_20: "-20%",
            loss_30: "-30%",
            loss_40: "-40%",
          },
          volatilityComfort: {
            very_low: "Molto bassa",
            low: "Bassa",
            medium: "Media",
            high: "Alta",
          },
        },
        riskProfiles: {
          conservative: "Conservativo",
          moderate: "Moderato",
          balanced: "Bilanciato",
          dynamic: "Dinamico",
          aggressive: "Aggressivo",
          unavailable: "Profilo non disponibile",
        },
      },
      academy: {
        title: "Academy",
        subtitle: "Il tuo percorso formativo",
        inProgress: "In corso",
        audiosCompleted: "audio completati",
        forYou: "Per te:",
      },
      macroContext: {
        eyebrow: "Contesto macro",
        readyTitle: "Scenario macro aggiornato",
        bannerTitle: "Report macro aggiornato",
        bannerBody:
          "Tassi, inflazione e scenari di mercato tradotti in segnali semplici per le tue decisioni.",
        emptyTitle: "Scenario in aggiornamento",
        emptyBody:
          "Appena la lettura macro sarà disponibile, qui vedrai la sintesi usata per dare contesto a portafogli e analisi.",
        generated: "Generato",
        ready: "Pronto",
        pending: "In arrivo",
        updated: "Aggiornato",
        autoRefresh: "Si aggiorna automaticamente appena il report è disponibile.",
        openDetail: "Apri report",
        signalReady: "Letto",
        signalPending: "In attesa",
        signals: ["Tassi", "Inflazione", "Valute"],
      },
      news: {
        eyebrow: "Notizie da seguire",
        title: "Notizie di mercato",
        body:
          "Una selezione mensile di notizie economiche rilevanti, tradotte e sintetizzate per aiutarti a leggerne l'impatto.",
        relevance: "Perché conta",
        openArticle: "Leggi la fonte",
        openAll: "Vedi tutte",
        updated: "Aggiornate",
      },
      portfolioCard: {
        emptyTitle: "Non hai ancora un portafoglio",
        emptyBody:
          "Crea un nuovo portafoglio oppure importa quello che possiedi già.",
        emptyCta: "Crea o importa portafoglio",
      },
      portfolioPanel: {
        title: "Il mio Portafoglio",
        subtitle: "Live performance · aggiornato oggi",
        saved: "Salvato",
        viewProposal: "Vedi proposta",
        meta: {
          base: "Base",
          updated: "Aggiornato",
          created: "Creato",
        },
        metrics: {
          invested: "Capitale investito",
          currentValue: "Valore attuale",
          return: "Rendimento",
          initialCapital: "Capitale iniziale",
          simulatedValue: "Valore simulato",
          simulatedReturn: "Rendimento simulato",
        },
        trend: {
          title: "Andamento",
          realRange: "Performance reale nel range selezionato",
          simulatedRange: "Performance simulata nel range selezionato",
          infoTitle:
            "In alto vedi il rendimento complessivo attuale; qui sotto la variazione del periodo scelto.",
          infoAria:
            "Info sulla differenza tra rendimento totale e performance del periodo",
          realMode: "Dalla creazione",
          simulationMode: "Simulazione storica",
          loading: "Caricamento andamento portafoglio...",
          emptyTitle: "Andamento non ancora disponibile",
          simulationEmptyTitle:
            "Dati storici non disponibili per questo portafoglio nel periodo selezionato.",
          emptyBody:
            "Il grafico reale parte dal primo close utile dopo la creazione del portafoglio. Se il portafoglio e appena nato o i mercati sono chiusi, prova la simulazione storica oppure torna dopo il prossimo giorno di borsa.",
          fxNote:
            "Nota: lo storico usa i prezzi locali degli strumenti; il cambio storico non e incluso.",
          simulationNote:
            "Simulazione basata sulla performance storica dell'allocazione corrente. I rendimenti passati non garantiscono quelli futuri.",
          creationEstimateNote:
            "Il calcolo usa la composizione attuale e i prezzi storici disponibili. Non rappresenta lo storico contabile delle operazioni.",
          chartAria: "Andamento del portafoglio",
        },
        periodic: {
          title: "Versamenti nel tempo",
          subtitle:
            "Scenario basato sui versamenti periodici indicati nel profilo.",
          planLabel: "Piano",
          contributions: "Versamenti",
          paidCapital: "Capitale versato",
          simulatedValue: "Valore con PAC",
          simulatedReturn: "Rendimento PAC",
          valueLine: "Valore simulato",
          capitalLine: "Capitale versato",
          noContributions:
            "Nel range selezionato non cade nessun versamento periodico.",
          loading: "Caricamento scenario versamenti...",
        },
        allocation: {
          equities: "Azioni",
          bonds: "Obbligazioni",
          commodities: "Materie prime",
          crypto: "Crypto",
          cash: "Componente monetaria",
        },
        table: {
          title: "Composizione dettagliata",
          showAll: "Mostra tutti",
          instrument: "Nome",
          composition: "Composizione",
          need: "Bisogno",
          weight: "Peso",
          value: "Valore",
          investedAmount: "Importo iniziale",
          currentValue: "Importo attuale",
          gain: "Variazione stimata",
          return: "Rendimento senza cambio",
          performanceNote:
            "Gli importi delle posizioni includono il cambio e la liquidità residua. Variazione e rendimento del periodo sono stime a pesi fissi, senza effetto cambio.",
          openSheet: "Apri scheda",
          empty: "Nessun dettaglio strumenti disponibile.",
          loading: "Caricamento dettaglio strumenti...",
        },
        proposal: "Proposta",
        fallbackSummary:
          "Portafoglio costruito in modo coerente con profilo, orizzonte e struttura target.",
        updatedAt: "Aggiornato",
        topHoldings: "Principali posizioni",
      },
      statuses: {
        not_started: "Non iniziato",
        in_progress: "In corso",
        completed: "Completato",
      },
    },
    academyPage: {
      headerTitle: "Academy",
      headerSubtitle: "Impara a investire, un modulo alla volta.",
      modulePrefix: "Modulo",
      overviewGreeting: "Ciao",
      overviewProgress: {
        beforeModules: "Hai completato",
        modules: "moduli",
        betweenModulesAndAudios: "su",
        and: "e",
        audios: "audio",
        continue: "Continua così!",
      },
      stats: {
        modules: "Moduli",
        chapters: "Capitoli",
        audios: "Audio",
      },
      gamification: {
        levelEyebrow: "Livello Academy",
        nextLevel: "Ancora {xp} XP per diventare {level}",
        maxLevel: "Hai raggiunto il livello massimo",
        missionEyebrow: "Missione della settimana",
        continueModule: "Continua con “{module}”",
        missionBody:
          "Completa il prossimo passo del percorso e fai avanzare il tuo livello.",
        missionCompleted: "Percorso completato",
        missionCompletedBody:
          "Hai sbloccato tutte le competenze dell’Academy.",
        missionCta: "Continua la missione",
        levelUp: {
          eyebrow: "Nuovo livello",
          body:
            "Il tuo percorso sta diventando più solido. Continua così.",
          cta: "Continua",
        },
        badges: {
          eyebrow: "Competenze",
          title: "I badge che hai conquistato",
          body:
            "Ogni badge rappresenta un modulo completato nel tuo percorso.",
          unlocked: "Sbloccato",
          locked: "Da sbloccare",
          items: [
            {
              label: "Fondamenta solide",
              description: "Principi di finanza personale",
            },
            {
              label: "Scelte bancarie",
              description: "Conti, carte e intermediari",
            },
            {
              label: "Numeri sotto controllo",
              description: "Rendimento e interesse composto",
            },
            {
              label: "Capitale protetto",
              description: "Liquidità, emergenze e obbligazioni",
            },
            {
              label: "Strategia di lungo periodo",
              description: "Azioni, ETF e asset allocation",
            },
          ],
        },
      },
      modulesTitle: "I tuoi moduli",
      meta: {
        chapters: "capitoli",
        audios: "audio",
        completed: "completati",
        chaptersCompleted: "capitoli completati",
      },
      backToModules: "Torna ai moduli",
      chapter: "Capitolo",
      audio: "Audio",
      quiz: "quiz",
      statusNotStarted: "Non iniziato",
      statusInProgress: "In corso",
      statusCompleted: "Completato",
      playAria: "Ascolta",
      completeAudioAria: "Segna audio completato",
      quizStart: {
        title: "Quiz",
        questions: "domande",
        open: "Apri quiz",
      },
      quizInline: {
        completedTitle: "Quiz completato",
        correctAnswers: "risposte corrette",
        completedBody:
          "Hai chiuso questo quiz con il {pct}%. Il risultato viene salvato nel tuo percorso.",
        saving: "Salvataggio del risultato...",
        saved: "Risultato salvato.",
        saveError: "Non sono riuscito a salvare il risultato.",
        retrySave: "Riprova il salvataggio",
        retry: "Rifai quiz",
        close: "Chiudi",
        chapterQuiz: "Quiz del capitolo",
        question: "Domanda",
        of: "di",
        closeQuiz: "Chiudi quiz",
        correct: "Corretto.",
        review: "Da rivedere.",
        score: "Punteggio",
        confirm: "Conferma",
        result: "Vedi risultato",
        next: "Avanti",
        conceptQuestion: "Quale concetto fa parte del capitolo \"{title}\"?",
        distractors: [
          "Controllare il portafoglio ogni giorno per reagire subito",
          "Concentrare tutto su un singolo strumento",
          "Ignorare costi, orizzonte e liquidità",
          "Cambiare strategia ogni volta che il mercato scende",
        ],
      },
      completion: {
        eyebrow: "Academy completata",
        title: "Hai completato il percorso",
        body:
          "Hai concluso tutti i moduli e raggiunto il livello massimo di conoscenza dell’Academy.",
        rewardTitle: "Sessione conclusiva disponibile",
        rewardBody:
          "Ora puoi richiedere una telefonata con un esperto affiliato a Unmatt per applicare quanto hai imparato al tuo portafoglio.",
        primaryCta: "Richiedi la sessione",
        secondaryCta: "Rivedi l’Academy",
        close: "Chiudi",
        expertQuestion:
          "Ho completato l’Academy e vorrei una sessione conclusiva sul mio portafoglio.",
      },
    },
    investorPage: {
      eyebrow: "Percorso investitore",
      title: "Profilo investitore",
      introBefore: "Questa fase serve a capire",
      introStrong: "chi sei",
      introAfter:
        "come investitore: obiettivi, orizzonte e rapporto con il rischio. Qui mettiamo ordine, senza ancora costruire la proposta.",
      optional: "Opzionale",
      optionalShort: "opz",
      oneStep: "1 step per schermata",
      actions: {
        editAnswers: "Modifica risposte",
        back: "Indietro",
        next: "Avanti",
        calculate: "Calcola profilo",
        recalculate: "Ricalcola profilo",
      },
      steps: {
        objective: {
          title: "Obiettivo",
          desc: "Capire cosa ti serve dal portafoglio (non cosa comprare).",
        },
        horizon: {
          title: "Orizzonte",
          desc: "Quanto tempo puoi lasciare investito senza toccarlo.",
        },
        risk: {
          title: "Rischio",
          desc: "Come reagisci a cali temporanei e quanto ti impattano davvero.",
        },
        plan: {
          title: "Piano",
          desc: "Capacita finanziaria, liquidita e vincoli legati a date.",
        },
        extras: {
          title: "Extra",
          desc: "Esperienza e valuta di riferimento (opzionale).",
        },
        review: {
          title: "Riepilogo",
          desc: "Rileggi tutto con calma, conferma e passa al portafoglio.",
        },
      },
      objective: {
        options: {
          growth: {
            title: "Crescita",
            description:
              "Punti ad aumentare il capitale nel tempo, accettando oscillazioni.",
          },
          income: {
            title: "Reddito",
            description:
              "Preferisci flussi più regolari, anche con crescita più moderata.",
          },
          protection: {
            title: "Protezione",
            description:
              "Priorità alla stabilità: vuoi limitare i cali e proteggere il capitale.",
          },
          mix: {
            title: "Mix",
            description: "Vuoi un compromesso: crescita + stabilità, senza estremi.",
          },
        },
        incomeQuestion:
          "Ti serve che il portafoglio generi entrate regolari nel breve?",
        incomeHintBefore: "Serve per capire se vuoi",
        incomeHintStrong: "cashflow",
        incomeHintAfter: "o se preferisci lasciare reinvestire tutto.",
        incomeOptions: {
          no: {
            title: "No",
            description: "Non mi serve cashflow nel breve.",
          },
          maybe: {
            title: "Forse",
            description: "Potrei averne bisogno, ma non è prioritario.",
          },
          yes: {
            title: "Sì",
            description: "Sì, voglio entrate più regolari nel breve.",
          },
        },
      },
      horizon: {
        options: {
          short: {
            title: "Breve (1-3 anni)",
            description:
              "Vuoi flessibilità: probabili prelievi o obiettivi vicini.",
          },
          medium: {
            title: "Medio (3-7 anni)",
            description:
              "Puoi reggere qualche oscillazione, ma non vuoi sorprese grosse.",
          },
          long: {
            title: "Lungo (7+ anni)",
            description:
              "Puoi lasciare lavorare il tempo: tolleri volatilità e recuperi.",
          },
        },
      },
      risk: {
        toleranceTitle: "Tolleranza al rischio",
        toleranceBody:
          "Non tecnico: quanto ti dà fastidio vedere il portafoglio scendere nel breve.",
        toleranceOptions: {
          low: {
            title: "Bassa",
            description: "Preferisco movimenti contenuti. Un -10% mi pesa molto.",
          },
          medium: {
            title: "Media",
            description:
              "Accetto oscillazioni moderate se ha senso nel lungo periodo.",
          },
          high: {
            title: "Alta",
            description: "Sono ok con alti e bassi: guardo al lungo termine.",
          },
        },
        drawdownTitle: "Domanda chiave",
        drawdownBefore: "Se il portafoglio fa",
        drawdownStrong: "-15%",
        drawdownAfter: "in un anno, cosa fai?",
        drawdownOptions: {
          sell: {
            title: "Vendo",
            description: "Preferisco fermare la perdita e rientrare più avanti.",
          },
          wait: {
            title: "Aspetto",
            description: "Tengo la rotta: so che può recuperare col tempo.",
          },
          buy: {
            title: "Compro",
            description: "Approfitto dei ribassi se la strategia resta valida.",
          },
        },
        maxDrawdownTitle: "Soglia di calo sopportabile",
        maxDrawdownBefore:
          "Qual è il calo massimo temporaneo che riesci a sopportare",
        maxDrawdownStrong: "senza cambiare piano",
        maxDrawdownAfter: "?",
        maxDrawdownOptions: {
          "10": {
            title: "-10%",
            description: "Oltre diventa difficile restare investito.",
          },
          "20": {
            title: "-20%",
            description: "Accetto un calo importante se ha senso.",
          },
          "30": {
            title: "-30%",
            description: "Sono consapevole: posso reggerlo senza panico.",
          },
          "40": {
            title: "-40%",
            description: "Molto alta tolleranza (oscillazioni forti).",
          },
          no_limit: {
            title: "Non mi importa del calo",
            description:
              "Non cambio piano per i ribassi, guardo al lungo periodo.",
          },
        },
        capacityTitle: "Capacità di rischio",
        capacityBody:
          "Se perdi una quota del capitale, quanto impatta davvero la tua vita (spese, serenità, progetti)?",
        capacityOptions: {
          low: {
            title: "Molto",
            description: "Un calo impatta parecchio: preferisco prudenza.",
          },
          medium: {
            title: "Medio",
            description: "Gestibile, ma non voglio volatilità estrema.",
          },
          high: {
            title: "Poco",
            description: "L'impatto è limitato: posso reggere oscillazioni.",
          },
        },
        sliderTitle: "Stabilità vs Crescita",
        sliderBody: "0 = più stabilità • 100 = più crescita (e più oscillazioni)",
        stability: "Stabilità",
        growth: "Crescita",
      },
      plan: {
        initialAmount: {
          label: "Importo iniziale",
          hint: "Numero indicativo. Serve per capire il peso del piano.",
          placeholder: "Es. 10000",
        },
        periodic: {
          label: "Versamenti periodici",
          hint: "Se prevedi di aggiungere capitale nel tempo.",
          placeholder: "Importo",
          none: "Nessuno",
          monthly: "Mensile",
          quarterly: "Trimestrale",
          yearly: "Annuale",
        },
        dateConstraints: {
          label: "Vincoli legati a date (opzionale)",
          hint: "Es. spese previste, casa, auto, scuola, trasferimenti.",
          placeholder: "Scrivi una nota breve...",
        },
        liquidity: {
          label: "Scenario: ti serve il 30% tra 12 mesi",
          hint:
            "Serve per capire quanto sei vincolato dalla liquidità (capacità di rischio).",
          options: {
            no_problem: {
              title: "No, non è un problema",
              description: "Potrei gestirlo senza stravolgere i piani.",
            },
            somewhat: {
              title: "Dipende / un po'",
              description: "Potrei farlo, ma con qualche compromesso.",
            },
            big_problem: {
              title: "Sì, sarebbe un problema",
              description:
                "Preferisco evitare rischi che mi costringano a vendere.",
            },
          },
        },
        incomeShock: {
          label: "Stress test: reddito meno stabile tra 12 mesi",
          hint:
            "Serve per capire se un imprevisto ti costringerebbe a vendere nel momento peggiore.",
          options: {
            no: {
              title: "No",
              description:
                "Anche con un periodo più incerto, non toccherei il portafoglio.",
            },
            maybe: {
              title: "Forse",
              description: "Dipende: potrei dover prelevare una parte.",
            },
            yes: {
              title: "Sì",
              description:
                "Probabilmente dovrei usare il portafoglio per coprire spese.",
            },
          },
        },
      },
      extras: {
        experience: {
          label: "Esperienza (opzionale)",
          hint: "Serve solo per calibrare spiegazioni e dettagli.",
          placeholder: "— Seleziona —",
          none: "Nessuna",
          basic: "Base",
          intermediate: "Media",
          advanced: "Avanzata",
        },
        currency: {
          label: "Valuta di riferimento (opzionale)",
          hint: "Quella con cui ragioni di solito.",
          placeholder: "— Seleziona —",
        },
      },
      review: {
        statusPrefix: "Stato del percorso:",
        confirmBody:
          "Confermando, salvi questo passaggio, chiudi il profilo investitore e sblocchi il passaggio Portafoglio.",
        yesSaved: "Sì (nota salvata)",
        no: "No",
        rows: {
          objective: "Obiettivo",
          horizon: "Orizzonte",
          risk: "Rischio",
          drawdown: "Reazione a -15%",
          riskCapacity: "Capacità di rischio",
          incomeNeed: "Cashflow nel breve",
          liquidity: "Scenario 30% tra 12 mesi",
          incomeShock: "Stress test reddito (12 mesi)",
          maxDrawdown: "Calo massimo sopportabile",
          stabilityGrowth: "Stabilità vs Crescita",
          initialAmount: "Importo iniziale",
          periodic: "Versamenti periodici",
          dateConstraints: "Vincoli su date",
          experience: "Esperienza",
          currency: "Valuta",
        },
      },
      labels: {
        statuses: {
          not_started: "Non iniziato",
          in_progress: "In corso",
          completed: "Completato",
        },
        objectives: {
          growth: "Crescita",
          income: "Reddito",
          protection: "Protezione",
          mix: "Mix",
        },
        horizons: {
          short: "Breve (1-3 anni)",
          medium: "Medio (3-7 anni)",
          long: "Lungo (7+ anni)",
        },
        risk: {
          low: "Basso",
          medium: "Medio",
          high: "Alto",
        },
        drawdown: {
          sell: "Vendo",
          wait: "Aspetto",
          buy: "Compro",
        },
        riskCapacity: {
          low: "Impatto alto (prudenza)",
          medium: "Impatto medio",
          high: "Impatto basso (tolleranza più alta)",
        },
        experience: {
          none: "Nessuna",
          basic: "Base",
          intermediate: "Media",
          advanced: "Avanzata",
        },
        incomeNeed: {
          no: "No",
          maybe: "Forse",
          yes: "Sì",
        },
        liquidity: {
          no_problem: "Non è un problema",
          somewhat: "Dipende / un po'",
          big_problem: "Sì, sarebbe un problema",
        },
        maxDrawdown: {
          "10": "-10%",
          "20": "-20%",
          "30": "-30%",
          "40": "-40%",
          no_limit: "Non mi importa del calo",
        },
        frequency: {
          monthly: "Mensile",
          quarterly: "Trimestrale",
          yearly: "Annuale",
          none: "Nessuno",
        },
      },
      loader: {
        titles: {
          computing: "Sto calcolando il profilo di rischio",
          ready: "Profilo di rischio pronto",
          error: "Non sono riuscito a calcolare il profilo",
        },
        subtitles: {
          computing:
            "Può richiedere fino a circa 1 minuto. Puoi continuare a usare l'app.",
          ready: "Tutto pronto. Puoi continuare.",
          error: "Puoi continuare comunque oppure riprovare.",
        },
        steps: ["Profilo", "Rischio", "Pronto"],
        retry: "Riprova",
        dashboard: "Vai alla Dashboard",
      },
    },
    portfolioBuilder: {
      entry: {
        eyebrow: "Portafoglio",
        title: "Come vuoi partire?",
        intro:
          "Puoi costruire un portafoglio da zero, oppure partire da un portafoglio che hai gia e importarlo da una pagina dedicata.",
        createTitle: "Crea da zero",
        createDescription:
          "Parti dal wizard guidato: scegli rischio, preferenze e struttura, poi generi la proposta.",
        createCta: "Crea da zero",
        importTitle: "Importa un portafoglio esistente",
        importDescription:
          "Se hai gia un portafoglio, puoi passare da una pagina dedicata per caricare CSV, PDF o inserire gli ISIN a mano.",
        importCta: "Vai all'import",
        importHelper: "Puoi usare subito il percorso di import dedicato.",
        premiumTitle: "Disponibile con Premium",
      },
      title: "Portafoglio",
      introBefore:
        "Inserisci solo quello che vuoi davvero decidere. Se lasci qualcosa vuoto,",
      introStrong: "Unmatt completa",
      introAfter:
        "i valori mancanti in modo coerente con il tuo profilo.",
      optional: "Opzionale",
      optionalShort: "opz",
      deleteConfirm: "Confermi che vuoi eliminare il portafoglio?",
      deleting: "Elimino...",
      deletePortfolio: "Elimina portafoglio",
      viewProposal: "Vedi proposta",
      actions: {
        editAnswers: "Modifica risposte",
        back: "Indietro",
        next: "Avanti",
        generating: "Genero...",
        generate: "Genera portafoglio",
      },
      steps: {
        base: {
          title: "Base",
          desc: "Rischio, geografia, valuta e importi, se vuoi indicarli.",
        },
        allocation: {
          title: "Allocazione",
          desc: "Template o percentuali personalizzate, se vuoi forzarle.",
        },
        extras: {
          title: "Extra",
          desc: "Copertura valuta, strumenti e note, se vuoi rifinire.",
        },
        review: {
          title: "Revisione",
          desc: "Controlla e genera la proposta.",
        },
      },
      help: {
        trigger: "Guida rapida",
        academyCta: "Vai in Academy per approfondire",
        base: {
          title: "Cosa stai impostando qui",
          intro:
            "Qui definisci le preferenze di partenza: profilo generale del portafoglio e contesto con cui costruirlo.",
          points: [
            "Rischio: piu stabilita significa in genere meno oscillazioni; piu crescita significa piu movimento nel tempo.",
            "Rendite: accumulo reinveste, distribuzione tende a staccare cedole o dividendi quando previsto.",
            "Valuta base e geografie: aiutano a capire come vuoi leggere il portafoglio e dove vuoi concentrarlo di piu.",
          ],
          academyHint:
            "Se vuoi chiarire concetti come rischio, accumulo o distribuzione:",
        },
        allocation: {
          title: "Come leggere l'allocazione",
          intro:
            "Qui decidi se lasciare un mix automatico oppure indicare tu le percentuali principali.",
          points: [
            "Azioni: puntano di piu sulla crescita, ma possono oscillare maggiormente nel breve periodo.",
            "Obbligazioni: in genere servono a rendere il portafoglio piu stabile rispetto a una quota fatta solo di azioni.",
            "Se inserisci percentuali manuali, la somma deve arrivare a 100%; se lasci vuoto, Unmatt completa tutto in automatico.",
          ],
          academyHint:
            "Se vuoi capire meglio la differenza tra azioni, obbligazioni, cash e materie prime:",
        },
        extras: {
          title: "A cosa servono queste scelte",
          intro:
            "Questo passaggio serve a rifinire il portafoglio con preferenze piu specifiche, solo se vuoi intervenire.",
          points: [
            "Copertura valutaria: riduce l'effetto delle oscillazioni tra valute quando investi in strumenti esteri, ma non e sempre necessaria.",
            "Strumenti: puoi lasciare l'impostazione automatica oppure indicare se preferisci una struttura piu semplice.",
            "Preferenze: qui puoi scrivere vincoli pratici, ad esempio cosa evitare o cosa vuoi sovrappesare.",
          ],
          academyHint:
            "Se vuoi chiarire termini come copertura valutaria o strumenti:",
        },
        review: {
          title: "Cosa stai controllando qui",
          intro:
            "Qui non stai ancora comprando nulla: verifichi che le scelte principali siano coerenti prima di generare.",
          points: [
            "Le voci automatiche verranno completate da Unmatt in modo coerente con il tuo profilo.",
            "Se qualcosa non ti convince, puoi tornare indietro e cambiare solo quel punto.",
            "Una volta generata, la proposta tradurra queste preferenze in una struttura concreta e leggibile.",
          ],
          academyHint:
            "Se vuoi capire meglio il significato delle scelte prima di generare:",
        },
      },
      base: {
        objectiveTitle: "A cosa serve questo portafoglio?",
        objectiveBody:
          "Indica lo scopo principale: guida la costruzione, senza diventare un comando rigido.",
        objectives: {
          capital_preservation: {
            title: "Protezione capitale",
            desc: "Priorita a stabilita e difesa del capitale.",
          },
          moderate_growth: {
            title: "Crescita bilanciata",
            desc:
              "Cerchi crescita mantenendo un equilibrio tra azioni e componenti più stabili.",
          },
          long_term_growth: {
            title: "Crescita orientata all’azionario",
            desc:
              "Dai più spazio all’azionario per puntare alla crescita nel lungo periodo, accettando oscillazioni più ampie se compatibili con il tuo profilo.",
          },
          income: {
            title: "Reddito / entrate periodiche",
            desc: "Vuoi privilegiare strumenti che possano generare flussi.",
          },
          cash_parking: {
            title: "Parcheggio liquidita",
            desc: "Vuoi una soluzione molto prudente per capitale temporaneo.",
          },
          mixed_or_unsure: {
            title: "Mix / non so",
            desc: "Lasci a Unmatt il compito di bilanciare le priorita.",
          },
        },
        incomeNeed: {
          label: "Ti serve che il portafoglio generi entrate periodiche?",
          hint: "Serve per capire se preferisci accumulare o ricevere flussi.",
          options: {
            none: {
              title: "No, preferisco accumulare",
              desc: "Preferisci reinvestire e far crescere il capitale.",
            },
            nice_to_have: {
              title: "Si, se possibile",
              desc: "Ti farebbe comodo, ma non deve dominare la costruzione.",
            },
            important: {
              title: "Si, e importante",
              desc: "Le entrate periodiche sono una priorita concreta.",
            },
            unknown: {
              title: "Non so",
              desc: "Lasci decidere in base al resto del profilo.",
            },
          },
        },
        yield: {
          label: "Preferenza sulle rendite",
          hint: "Se non sai, lascia vuoto o scegli Non so.",
          auto: "Usa impostazione automatica",
          accumulation: "Accumulo",
          distribution: "Distribuzione",
          dontKnow: "Non so",
        },
        horizon: {
          label: "Per quanto tempo pensi di destinare questo capitale al portafoglio?",
          hint: "Questo non modifica il tuo profilo rischio: serve per costruire il portafoglio.",
          options: {
            lt_12m: {
              title: "Meno di 12 mesi",
              desc: "Hai bisogno di molta flessibilita.",
            },
            "1_3y": {
              title: "1-3 anni",
              desc: "Orizzonte breve, meglio evitare sorprese eccessive.",
            },
            "3_7y": {
              title: "3-7 anni",
              desc: "Puoi accettare un po' piu di movimento.",
            },
            gt_7y: {
              title: "Oltre 7 anni",
              desc: "Il capitale puo lavorare piu a lungo.",
            },
          },
        },
        withdrawal: {
          label: "Ti servira una parte di questo capitale nei prossimi mesi/anni?",
          hint: "Se si, indicalo come prelievo previsto: per ora ne gestiamo uno.",
          noTitle: "No",
          noDesc: "Non prevedi uscite rilevanti da questo capitale.",
          yesTitle: "Si",
          yesDesc: "Hai una spesa o uscita possibile da considerare.",
          amountPlaceholder: "Importo previsto",
          probability: {
            certain: "Certo",
            probable: "Probabile",
            possible: "Possibile",
          },
        },
        riskUsage: {
          label: "Quanto vuoi che questo portafoglio usi il tuo profilo rischio?",
          hint:
            "Il profilo calcolato resta il limite massimo. Obiettivo, orizzonte e prelievi possono rendere il portafoglio piu prudente.",
          profileLabel: "Profilo massimo calcolato",
          profileFallback: "non disponibile",
          options: {
            auto: {
              title: "Non so, suggerisci tu",
              desc:
                "Unmatt sceglie un uso coerente del profilo in base a obiettivo, orizzonte e liquidita.",
            },
            profile_consistent: {
              title: "Coerente con il mio profilo",
              desc:
                "Usa in modo pieno ma ragionevole la parte alta del rischio coerente con obiettivo e orizzonte.",
            },
            more_defensive: {
              title: "Piu prudente del mio profilo",
              desc:
                "Riduce il rischio e puo mantenere una quota azionaria contenuta e diversificata.",
            },
            capital_protection: {
              title: "Protezione capitale",
              desc:
                "Privilegia obbligazioni difensive e strumenti monetari, escludendo l'azionario.",
            },
          },
          conflict: {
            title: "Crescita e protezione capitale",
            body:
              "La protezione capitale prevale: la proposta non includera azionario. Per mantenerne una quota contenuta, scegli Piu prudente del mio profilo.",
          },
          allEquity: {
            eyebrow: "Scelta indipendente dal profilo",
            title: "Voglio un portafoglio 100% azionario",
            body:
              "Puoi richiederlo anche se profilo, obiettivo, orizzonte, rendite o prelievi suggerirebbero maggiore prudenza.",
            action: "Scegli 100% azionario",
            selected: "100% azionario selezionato",
            modalEyebrow: "Conferma esplicita",
            modalTitle: "Confermi un portafoglio 100% azionario?",
            modalBody:
              "Il tuo profilo investitore non verra modificato. Questo singolo portafoglio sara costruito con target strategico 100% azioni e senza obbligazioni, materie prime o liquidita strategica, anche se le altre risposte indicano esigenze piu prudenti. Il valore puo subire oscillazioni e perdite rilevanti; eventuale liquidita residua potra dipendere solo dall'acquisto di quote intere.",
            cancel: "Annulla",
            confirm: "Confermo il 100% azionario",
          },
        },
        currency: {
          label: "Valuta del portafoglio",
          hint:
            "Precompilata dal profilo. Cambiala solo se vuoi leggere questo portafoglio in un'altra valuta.",
          auto: "Usa la valuta del profilo",
        },
        amounts: {
          label: "Capitale iniziale",
          hint:
            "Indica il capitale che vuoi investire ora. Per generare una proposta eseguibile con quote intere puo essere richiesto un capitale iniziale minimo.",
          minWarning:
            "Importo minimo consigliato: 500 nella valuta base. Con importi inferiori non riusciamo a costruire una proposta affidabile.",
          amountPlaceholder: "Capitale iniziale",
        },
        geoTitle: "Aree geografiche",
        geoBody:
          "Scegli le aree che vuoi mettere in risalto: una base Globale resta diversificata e può includere anche USA e mercati emergenti.",
        geos: {
          global: "Globale",
          switzerland: "Svizzera",
          usa: "USA",
          europe: "Europa",
          emerging: "Mercati emergenti",
          asia: "Asia",
        },
      },
      allocation: {
        title: "Allocation manuale opzionale",
        emptyNotice:
          "L'allocation manuale e una preferenza forte, ma sara rispettata solo se compatibile con il profilo rischio e con i vincoli tecnici.",
        custom: "Voglio indicare percentuali personalizzate",
        customDesc:
          "Le useremo come preferenza forte, adattandole se superano il profilo.",
        equities: "Azioni (%)",
        bonds: "Obbligazioni (%)",
        commodities: "Materie prime (%)",
        cash: "Liquidità (%)",
        warningPrefix: "Somma attuale:",
        warningSuffix: "Deve fare 100% per essere inviata.",
        automatic: "Usa allocazione automatica",
        automaticDesc:
          "Unmatt costruisce l'allocation coerente con profilo, obiettivo e vincoli.",
        allEquityTitle: "Allocation fissata al 100% azionario",
        allEquityBody:
          "Hai confermato una scelta indipendente dal profilo. Le percentuali non sono modificabili in questo passaggio.",
        allEquitySummary:
          "Azioni 100% · Obbligazioni 0% · Materie prime 0% · Liquidità 0%",
        warnings: {
          equity:
            "Questa preferenza supera il limite azionario del tuo profilo. Unmatt la usera come indicazione, ma la adattera.",
          commodities:
            "Questa preferenza supera il limite sulle materie prime del tuo profilo. Unmatt la adattera.",
          cash:
            "Questa preferenza prevede meno liquidita del minimo previsto dal tuo profilo. Unmatt la adattera.",
        },
      },
      extras: {
        academyCta: "Approfondisci in Academy",
        hedge: {
          label: "Copertura valutaria",
          hint:
            "E diversa dalla valuta base: riguarda quanto vuoi ridurre il rischio cambio sugli strumenti esteri.",
          help:
            "La copertura limita l’effetto delle oscillazioni tra valute, soprattutto sulla parte difensiva. Se non vuoi scegliere, Unmatt valuta la soluzione più coerente.",
          auto: "Guidami nella scelta",
          dontKnow: "Guidami nella scelta",
          none: "Accetto esposizione globale non coperta",
          bondsOnly: "Riduci soprattutto sulla parte difensiva",
          reduce_fx_risk: "Riduci il rischio cambio dove possibile",
        },
        instruments: {
          label: "Stile strumenti",
          hint:
            "Questa scelta riguarda il tipo di strumenti, non l'asset allocation. Un ETF puo dare esposizione azionaria, obbligazionaria, monetaria o a materie prime.",
          help:
            "Gli ETF/ETC raccolgono più esposizioni in un solo strumento; le obbligazioni singole rappresentano invece un unico emittente e una specifica scadenza.",
          auto: "Guidami nella scelta",
          dontKnow: "Guidami nella scelta",
          etfOnly: "Solo ETF/ETC diversificati, anche azionari",
          etfPlusBonds: "ETF/ETC + obbligazioni singole",
        },
        preferenceTags: {
          label: "Preferenze tematiche (opzionale)",
          hint:
            "Ogni tema può ricevere uno spazio dedicato: scegline meno se preferisci una proposta più essenziale.",
          placeholder: "Seleziona un tema",
          remove: "Rimuovi preferenza",
          limit: "Massimo 3 preferenze",
        },
        note: {
          label: "Altre indicazioni (opzionale)",
          hint:
            "Aggiungi qui sfumature utili a orientare la proposta; percentuali ed esclusioni restano indicazioni, non regole automatiche.",
          placeholder: "Aggiungi un contesto breve...",
        },
        premiumTitle: "Premium (esempio)",
        premiumBody:
          "Ribilanciamento automatico e regole avanzate possono diventare un servizio premium.",
      },
      review: {
        existingResult:
          "Esiste gia un portafoglio salvato: puoi rigenerare o modificare i parametri.",
        automaticNotice:
          "Se qualcosa e automatico, puoi lasciarlo cosi: Unmatt lo completera quando generi.",
        automatic: "automatico",
        defaultPrefix: "default:",
        none: "Nessuno",
        yes: "Si",
        no: "No",
        adaptSuffix: "— da adattare al profilo",
        allEquityNotice:
          "Hai scelto esplicitamente un portafoglio 100% azionario indipendentemente dal profilo. Il profilo investitore resta invariato.",
        rows: {
          objective: "Obiettivo",
          incomeNeed: "Entrate periodiche",
          horizon: "Orizzonte",
          withdrawals: "Prelievi previsti",
          maxProfile: "Profilo massimo",
          riskUsage: "Uso del rischio",
          yield: "Rendite",
          currency: "Valuta",
          geos: "Geografie",
          amount: "Importo",
          hedge: "Copertura valuta",
          instruments: "Strumenti",
          allocation: "Preferenza allocation",
          preferenceTags: "Preferenze tematiche",
          note: "Note",
        },
      },
      labels: {
        objectives: {
          capital_preservation: "Protezione capitale",
          moderate_growth: "Crescita bilanciata",
          long_term_growth: "Crescita orientata all’azionario",
          income: "Reddito / entrate periodiche",
          cash_parking: "Parcheggio liquidita",
          mixed_or_unsure: "Mix / non so",
        },
        incomeNeed: {
          none: "No, preferisco accumulare",
          nice_to_have: "Si, se possibile",
          important: "Si, e importante",
          unknown: "Non so",
        },
        horizon: {
          lt_12m: "Meno di 12 mesi",
          "1_3y": "1-3 anni",
          "3_7y": "3-7 anni",
          gt_7y: "Oltre 7 anni",
        },
        riskUsage: {
          auto: "Non so, suggerisci tu",
          profile_consistent: "Coerente con il mio profilo",
          more_defensive: "Piu prudente del mio profilo",
          capital_protection: "Protezione capitale",
          all_equity: "100% azionario, per mia scelta esplicita",
        },
        withdrawalProbability: {
          certain: "Certo",
          probable: "Probabile",
          possible: "Possibile",
        },
        yields: {
          accumulation: "Accumulo",
          distribution: "Distribuzione",
          dont_know: "Non so",
        },
        hedge: {
          dont_know: "Guidami nella scelta",
          none: "Accetto esposizione globale non coperta",
          bonds_only: "Riduci soprattutto sulla parte difensiva",
          all: "Riduci il rischio cambio dove possibile",
        },
        instruments: {
          dont_know: "Guidami nella scelta",
          etf_only: "Solo ETF/ETC diversificati, anche azionari",
          etf_plus_bonds: "ETF/ETC + obbligazioni singole",
        },
      },
      loader: {
        titles: {
          computing: "Sto generando il portafoglio",
          ready: "Portafoglio pronto",
          error: "Non sono riuscito a generare il portafoglio",
        },
        subtitles: {
          computing:
            "Può richiedere fino a circa 5 minuti. Puoi continuare a usare l'app.",
          ready: "Tutto pronto. Puoi continuare.",
          error: "Puoi continuare comunque oppure riprovare.",
        },
        steps: ["Analisi", "Segnali", "Pronta"],
        retry: "Riprova",
        dashboard: "Vai alla Dashboard",
      },
    },
    expertPage: {
      header: {
        kicker: "Revisione umana",
        title: "Parla con un esperto",
        body:
          "Ricevi una seconda lettura umana oppure fatti accompagnare nella finalizzazione del portafoglio e nell'eventuale acquisto con un consulente abilitato.",
        cta: "Nuova richiesta",
      },
      method: {
        kicker: "Come funziona",
        steps: [
          {
            title: "Invia la domanda",
            body: "Indica il portafoglio e spiegaci in modo semplice cosa vuoi approfondire.",
          },
          {
            title: "Lettura dell'esperto",
            body: "Un esperto affiliato a Unmatt esamina la richiesta e, se lo desideri, ti aiuta a finalizzare il portafoglio.",
          },
          {
            title: "Risposta",
            body: "Troverai la risposta nello storico; durante la telefonata potrai anche valutare i passaggi per l'acquisto con un consulente abilitato.",
          },
        ],
      },
      summary: {
        total: "Totale",
        open: "Aperte",
        inReview: "In revisione",
        completed: "Completate",
      },
      history: {
        title: "Le tue richieste",
        active: (count: number) => `${count} attive`,
        completed: (count: number) => `${count} completate`,
      },
      status: {
        draft: "Bozza",
        submitted: "Inviata",
        inReview: "In revisione",
        completed: "Completata",
        cancelled: "Annullata",
      },
      fields: {
        portfolioId: "Portafoglio",
        userQuestion: "Domanda per l'esperto",
        phoneCall: "Telefonata",
      },
      form: {
        kicker: "Nuova richiesta",
        title: "Scrivi all'esperto",
        body:
          "Scegli il portafoglio e descrivi il dubbio principale. Ti aggiorneremo nello storico della richiesta.",
        questionPlaceholder:
          "Es. Vorrei capire meglio i rischi principali di questo portafoglio e quali aspetti dovrei monitorare.",
        noPortfolio: "Nessun portafoglio collegato",
        defaultPortfolio: "default",
        validation: "Inserisci una domanda per l'esperto.",
        saveError: "Non sono riuscito a creare la richiesta.",
        cancelError: "Non sono riuscito ad annullare la richiesta.",
        saving: "Invio...",
        submit: "Invia richiesta",
        cancel: "Annulla",
        phoneCallTitle: "Richiedi una telefonata",
        phoneCallBody:
          "Con Premium puoi richiedere ogni 6 mesi una telefonata con un esperto affiliato a Unmatt, anche per finalizzare il portafoglio e valutare l'acquisto con un consulente abilitato. Ti contatteremo via email per concordare giorno, orario e recapito.",
        disclaimer:
          "La revisione ha finalita informative ed educative. L'eventuale finalizzazione e acquisto avvengono con un consulente abilitato, secondo il servizio concordato.",
      },
      empty: {
        kicker: "Storico vuoto",
        title: "Nessuna revisione richiesta.",
        body:
          "Quando vuoi una seconda lettura umana, crea una richiesta e la ritroverai qui con il suo stato.",
        cta: "Nuova richiesta",
      },
      cards: {
        createdAt: "Creata",
        updatedAt: "Aggiornata",
        notLinked: "Non collegato",
        pendingReport:
          "Report non ancora disponibile. La richiesta resta nello storico e verra aggiornata quando completata.",
        cancel: "Annulla richiesta",
        phoneCallRequested: "Richiesta",
        phoneCallNotRequested: "Non richiesta",
      },
      conversation: {
        title: "Conversazione",
        you: "Tu",
        expert: "Esperto Unmatt",
        placeholder: "Scrivi una risposta o chiedi un chiarimento…",
        send: "Invia messaggio",
        sending: "Invio…",
        replyError: "Non sono riuscito a inviare il messaggio.",
        closed: "La revisione è conclusa. La conversazione resta disponibile nello storico.",
      },
      report: {
        kicker: "Report umano",
        fallbackTitle: "Report esperto",
        strengths: "Punti di forza",
        weaknesses: "Criticita",
        monitoring: "Da monitorare",
        notes: "Note dell'esperto",
      },
    },
    portfolioWidgets: {
      wallet: {
        title: "Performance live portafoglio",
        subtitle:
          "Basata sulle quantita: confronto tra valore attuale e valore alle quotazioni di creazione.",
        loading: "Caricamento...",
        noData: "Nessun dato performance disponibile.",
        labels: {
          base: "Base",
          coverage: "Copertura",
          updated: "Aggiornato",
          created: "Creato",
          invested: "Capitale investito",
          current: "Valore attuale",
          returnFromStart: "Rendimento da inizio",
          notes: "Note",
        },
        notes: {
          residualCash:
            "Liquidita residua dovuta all'arrotondamento a quote intere, non investita.",
          partialCoverage:
            "Copertura sotto il 100%: alcuni asset non hanno prezzo disponibile.",
        },
      },
      performanceAsset: {
        title: "Performance per strumento",
        loadingSubtitle: "Caricamento performance per singolo strumento...",
        emptyTitle: "Performance",
        emptySubtitle:
          "Nessun dato performance disponibile: manca il portafoglio o lo snapshot.",
        subtitle:
          "Prezzi in valuta strumento. La performance non include l'impatto cambio.",
        asOf: "Aggiornato",
        openSheet: "Apri scheda",
        columns: {
          name: "Nome",
          isin: "ISIN",
          weight: "Peso",
          then: "Prima",
          now: "Ora",
          ccy: "Valuta",
          perf: "Perf",
        },
      },
      snapshot: {
        title: "Performance intervallo",
        subtitle:
          "Rendimento ipotetico del periodo selezionato, pesato e close-to-close.",
        loading: "Caricamento...",
        noData: "Nessun dato snapshot disponibile.",
        custom: "Custom",
        start: "Inizio",
        end: "Fine",
        endTitle: "La data finale e calcolata dal server",
        base: "Base",
        updated: "Aggiornato",
        coverage: "Copertura",
        range: "Intervallo",
        requestedStart: "Inizio richiesto",
        serverUsed: "Server usato",
        days: "giorni",
        missing: "Mancante",
        finalValue: "Valore finale ipotetico",
        periodReturn: "Rendimento nel periodo",
        annualReturn: "Rendimento annuo medio",
        partialCovered: "Parziale",
        covered: "coperto",
        closeToClose: "Close-to-close",
        annualized: "Annualizzato",
        longerRanges: "Significativo su intervalli piu lunghi",
        topContributors: "Top contributor del periodo",
        contributorsHint: "peso - rendimento periodo - contributo",
        openSheet: "Apri scheda",
        noHoldings: "Nessuno strumento disponibile.",
        notes: "Note",
        partialCoverage: "Copertura parziale:",
        missingHoldings: "Strumenti mancanti:",
      },
    },
    assetDetail: {
      title: "Dettaglio asset",
      subtitlePrefix: "Dettaglio strumento per:",
      back: "Indietro",
      copyIsin: "Copia ISIN",
      copyTicker: "Copia ticker",
      copied: "Copiato",
      copyFailed: "Copia non riuscita",
      loadFailed: "Impossibile caricare",
      error: "Errore",
      marketProfile: "Profilo mercato",
      priceTrend: "Andamento prezzo",
      chartUnavailable: "Grafico non disponibile",
      points: "punti",
      asOf: "aggiornato al",
      lastClose: "Ultima chiusura",
      periodPerformance: "Performance del periodo",
      periodPerformanceFrom: "dal",
      periodPerformanceTo: "al",
    },
    marketProfile: {
      title: "Profilo mercato",
      country: "Paese:",
      accumulating: "Accumulazione",
      distributing: "Distribuzione",
      inferred: "stimato",
      price: "Prezzo",
      range: "Range",
      beta: "Beta",
      marketCap: "Capitalizzazione",
      lastDividend: "Ultimo dividendo",
      dividendYield: "Rendimento da dividendi",
      earningsPerShare: "Utile per azione",
      peRatio: "Rapporto prezzo/utili",
      profitMargin: "Margine di profitto",
      returnOnEquity: "Rendimento del capitale proprio",
      movingAverage50: "Media mobile 50 giorni",
      movingAverage200: "Media mobile 200 giorni",
      fundAssets: "Patrimonio del fondo",
      distributionYield: "Rendimento distribuzioni",
      launchDate: "Data di lancio",
      issuer: "Emittente",
      benchmark: "Indice di riferimento",
      distributionFrequency: "Frequenza distribuzioni",
      domicile: "Domicilio",
      ongoingCharge: "Costo corrente",
      holdingsCount: "Numero di componenti",
      fundCategory: "Categoria fondo",
      volume: "Volume",
      sector: "Settore",
      industry: "Industria",
      identifiers: "Identificativi",
      exchange: "Borsa:",
      facts: "Dati",
      employees: "Dipendenti:",
      trading: "Trading:",
      adrFund: "ADR/Fondo:",
      noAdr: "no ADR",
      fund: "Fondo",
      noFund: "no Fondo",
      yes: "si",
      no: "no",
      locationContact: "Sede e contatti",
      address: "Indirizzo:",
      phone: "Telefono:",
      website: "Sito:",
      description: "Descrizione",
      rawJson: "JSON grezzo",
    },
    marketIdeas: {
      eyebrow: "Idee",
      title: "Idee da esplorare",
      intro:
        "Scopri i segnali selezionati da Unmatt e gli strumenti proposti dalla community.",
      unmattSourceTab: "Da Unmatt",
      communitySourceTab: "Dalla community",
      updated: "Aggiornato",
      expires: "Prossimo aggiornamento entro",
      empty: "Nessun segnale settimanale disponibile.",
      emptyArchive: "Le idee concluse compariranno qui con il risultato finale.",
      activeTab: "In corso",
      archiveTab: "Archivio",
      ideaDate: "Pubblicata il",
      resultDate: "Risultato finale il",
      inProgress: "In osservazione",
      awaitingClose: "In attesa del prezzo di chiusura",
      completed: "Conclusa",
      sentiment: "Tono delle notizie",
      sentimentScale: "su 1",
      sentimentNote:
        "Indica quanto il tono dei contenuti analizzati è positivo o negativo. Non è una previsione del prezzo.",
      toneLabels: {
        positive: "Positivo",
        negative: "Negativo",
        mixed: "Misto",
      },
      mentions: "contenuti analizzati",
      why: "Perché è rilevante",
      referenceAsset: "Strumento di riferimento",
      sources: "Fonti",
      performance: "Andamento successivo",
      awaiting: "In attesa",
      sinceIdea: "Dalla data dell’idea",
      sevenDays: "7 giorni",
      finalResult: "Risultato a 15 giorni",
      simulate: "Simula nel portafoglio",
      simulationEyebrow: "Simulazione",
      simulationTitle: "Valuta l’impatto sul tuo portafoglio",
      simulationIntro:
        "Scegli il portafoglio e l’importo che stai considerando. Vedrai l’anteprima completa prima di decidere se applicare la modifica.",
      portfolioLabel: "Portafoglio",
      amountLabel: "Importo da simulare",
      additionalAmountLabel: "Importo aggiuntivo",
      alreadyHeld:
        "Questo strumento è già presente: la simulazione aumenterà il suo importo attuale.",
      continueToPreview: "Prepara anteprima",
      noPortfolio: "Crea o importa un portafoglio prima di avviare la simulazione.",
      simulationFooter:
        "La simulazione non modifica il portafoglio e non costituisce una raccomandazione di acquisto.",
      close: "Chiudi",
      directions: {
        positive: "Sentiment positivo",
        negative: "Sentiment negativo",
        mixed: "Sentiment misto",
      },
      disclaimer:
        "Questi segnali descrivono ciò che sta attirando l’attenzione del mercato. Non sono raccomandazioni di acquisto o vendita.",
      community: {
        title: "Idee della community",
        intro:
          "Proponi uno strumento da valutare o segui le verifiche già avviate. Un’idea può essere simulata nel portafoglio solo dopo l’approvazione di Unmatt.",
        propose: "Proponi uno strumento",
        formTitle: "Condividi un’idea",
        formIntro:
          "Indica lo strumento e perché ritieni utile valutarlo. La proposta è anonima, salvo tua scelta di mostrare il nickname.",
        instrumentName: "Nome dello strumento",
        instrumentPlaceholder: "Es. VanEck Video Gaming and eSports",
        identifier: "ISIN o simbolo, se lo conosci",
        identifierPlaceholder: "Es. IE00BYWQWR46 o AAPL.US",
        identifierHelp:
          "Se lo strumento viene riconosciuto, nome e caratteristiche principali vengono compilati automaticamente.",
        motivation: "Perché dovrebbe essere valutato?",
        motivationPlaceholder:
          "Spiega in modo semplice cosa rende interessante questo strumento.",
        ownsInstrument: "È già presente nel mio portafoglio",
        submit: "Invia proposta",
        submitting: "Invio in corso…",
        cancel: "Annulla",
        empty: "Nessuna proposta della community disponibile.",
        communityIdea: "Idea della community",
        proposedBy: "Proposta da",
        submittedOn: "Proposta il",
        submittedByMe: "Proposta da te",
        identifierLabel: "Identificativo indicato",
        instrumentDetails: "Dettagli dello strumento",
        approvedInstrument: "Strumento verificato",
        unmattResponse: "Esito della verifica",
        integrate: "Simula nel portafoglio",
        waiting:
          "L’integrazione sarà disponibile soltanto se Unmatt approva lo strumento e lo rende attivo nell’universo.",
        statuses: {
          submitted: "Inviata",
          under_review: "In verifica",
          approved: "Approvata",
          rejected: "Non approvata",
        },
        submitSuccess:
          "Proposta inviata. Sarà visibile nella community dopo la verifica e l’approvazione di Unmatt.",
        submitError: "Non è stato possibile inviare la proposta.",
        openLimit:
          "Hai già cinque proposte in attesa. Attendi l’esito prima di inviarne un’altra.",
        shareNicknameAs: "Pubblica come",
        shareNicknameHelp:
          "La spunta vale solo per questa idea. Senza spunta resterai anonimo.",
        nicknameMissing:
          "Vuoi firmare pubblicamente l’idea con un nickname?",
        setNickname: "Imposta un nickname",
        nicknameRequired:
          "Imposta un nickname nel profilo prima di condividerlo.",
        anonymous: "Anonimo",
        privacy:
          "Il tuo indirizzo email non viene mostrato pubblicamente.",
      },
    },
    macroReport: {
      title: "Scenario",
      generated: "Generato",
      expires: "Scade",
      reportId: "ID report",
      reportMeta: "Aggiornamento",
      languages: "Lingue",
      reportEyebrow: "Lettura completa",
      footerNote:
        "Report generato automaticamente dai dati macro disponibili.",
      emptyBody:
        "Nessun report disponibile: endpoint vuoto o report non ancora generato.",
      purpose: "A cosa serve",
      introTitle:
        "Questo macro report ti aiuta a leggere meglio il contesto prima di decidere.",
      introBody:
        "Riassume cosa sta succedendo su crescita, inflazione, tassi e rischio di mercato, per aiutarti a capire quali forze possono incidere oggi sui mercati e sul tuo portafoglio.",
      cards: [
        {
          title: "Contesto",
          note: "Ti mostra le forze macro che stanno muovendo i mercati.",
        },
        {
          title: "Impatto pratico",
          note: "Ti aiuta a capire dove puo aumentare o ridursi il rischio.",
        },
        {
          title: "Scelte più consapevoli",
          note:
            "Ti aiuta a distinguere i segnali importanti dal rumore di breve periodo.",
        },
      ],
      howTitle: "Come leggerlo",
      howItems: [
        "Report: quadro completo e aggiornato del contesto macro.",
        "Guida semplice: versione piu leggibile, meno tecnica.",
        "Polso macro: tabella rapida per cogliere subito i segnali chiave.",
      ],
      tabs: {
        report: "Report",
        newbie: "Guida semplice",
        pulse: "Polso macro",
        edge: "Sintesi",
        news: "Notizie",
        sources: "Fonti",
      },
      tabTitles: {
        report: "Report completo",
        newbie: "Guida semplice",
        pulse: "Punti chiave",
        edge: "Sintesi operativa",
        news: "Notizie di mercato",
        sources: "Dati utilizzati",
      },
      news: {
        empty: "Nessuna notizia selezionata in questa edizione.",
        relevance: "Perché conta",
        openArticle: "Apri la fonte",
      },
      sourceLabels: {
        provider: "Dati economici e finanziari raccolti da fonti specialistiche selezionate.",
        selectedSources: "Fonti specialistiche",
        economicEvents: "Eventi economici",
        interestRates: "Tassi di riferimento e policy",
        fundingStress: "Indicatori di stress monetario",
        macroIndicators: "Indicatori macro strutturali",
        news: "Notizie economiche selezionate",
        model: "Modello editoriale",
        items: "{count} elementi utilizzati",
        unavailable: "Dato non disponibile in questa edizione.",
      },
      empty: {
        reportText: "reportText vuoto.",
        newbieText: "newbieText vuoto.",
        enrichmentText: "enrichmentText vuoto.",
        edgeTileText: "edgeTileText vuoto.",
        executiveTakeaway: "executiveTakeaway vuoto.",
        weoParsed: "weoRaw vuoto o non parsabile.",
        webContextRaw: "webContextRaw vuoto.",
      },
      sidebar: {
        executive: "Sintesi",
        rawSnapshot: "Raw Snapshot (debug)",
        docInfo: "Info documento",
      },
    },
    portfolioProposal: {
      header: {
        title: "Proposta Portafoglio",
        subtitle: "Costruita in base al tuo profilo e ai tuoi obiettivi.",
        unavailableTitle: "Proposta non disponibile",
        unavailableBody:
          "Non trovo una proposta salvata oppure la generazione e fallita.",
        errorPrefix: "Errore",
        backToPortfolio: "Torna al passaggio Portafoglio",
        newProposal: "Nuova proposta",
      },
      profileChangedNotice: {
        title: "Profilo aggiornato",
        body:
          "Attenzione: il profilo investitore è stato aggiornato. Tieni conto dei possibili impatti sul portafoglio: il ribilanciamento è consigliato.",
        profileUpdatedAt: "Profilo",
        portfolioUpdatedAt: "Portafoglio",
        cta: "Vai al ribilanciamento",
      },
      policyAlignmentNotice: {
        title: "Portafoglio importato senza modifiche",
        body:
          "Alcune esposizioni differiscono dai criteri che Unmatt applicherebbe oggi al tuo profilo. Il portafoglio è stato conservato integralmente.",
        keep: "Mantieni così",
        improve: "Migliora con Unmatt",
        fxBody: "Scostamento dalla copertura valutaria richiesta:",
        fxUnverified: "copertura non verificabile:",
      },
      sourceImportNotice: {
        title: "Differenze con il tuo portafoglio importato",
        body:
          "Confronto puntuale tra le posizioni del portafoglio importato e quelle della proposta migliorata.",
        removedTitle: "Posizioni tolte",
        addedTitle: "Posizioni aggiunte",
        proposalTitle: "Posizioni nella proposta migliorata",
        removedCount: "tolte",
        addedCount: "aggiunte",
        proposalCount: "nella proposta",
        importedWeight: "Peso importato",
        proposedWeight: "Peso proposto",
        importedAmount: "Importo importato",
        proposedAmount: "Importo proposto",
        unknownInstrument: "Strumento non identificato",
        reasons: {
          USER_REQUESTED_EXCLUSION: "Escluso su tua richiesta",
          UNRESOLVABLE_INSTRUMENT: "ISIN non disponibile nei nostri sistemi",
          EXCLUDED_BY_FX_POLICY: "Copertura valutaria non coerente con la valuta base",
          RECOGNIZED_NOT_SELECTED: "Strumento riconosciuto, non selezionato nella proposta",
        },
      },
      preferenceAlignmentNotice: {
        title: "Preferenze non rappresentate",
        body:
          "Alcune preferenze espresse non sono presenti nella composizione finale della proposta:",
        blocked: "Non compatibile con i vincoli attuali",
        notSelected: "Non selezionata nella proposta finale",
      },
      narrative: {
        whyTitle: "Perché questo portafoglio",
        warningsTitle: "Da considerare",
        manualChangesTitle: "Composizione modificata",
        manualChangesExplanation:
          "Hai modificato direttamente strumenti o importi. La composizione mostrata riflette le modifiche applicate; la motivazione strategica verrà rielaborata con la prossima proposta guidata da Unmatt.",
        manualChangesBody:
          "Per aggiornare anche la motivazione strategica, genera una nuova proposta guidata da Unmatt.",
        capitalProtectionWarning:
          "La protezione del capitale è un obiettivo, non una garanzia. Anche gli strumenti difensivi possono subire oscillazioni o perdite.",
        strategyFallback:
          "L'allocazione distribuisce il rischio tra azioni, obbligazioni, liquidita e asset diversificanti per costruire un percorso piu leggibile e sostenibile nel tempo.",
      },
      tabs: {
        composition: "Composizione portafoglio",
        instruments: "Strumenti consigliati",
        performance: "Performance",
        analysis: "Allocazione",
      },
      composition: {
        categoriesToggle: "Categorie",
        needsToggle: "Bisogni",
        costsToggle: "Costi",
        totalValue: "Valore totale",
        riskIndicator: "Indicatore di rischio",
        highRisk: "Alto",
        lowRisk: "Basso",
        position: "Posizione",
        riskLabels: {
          conservative: "Conservativo",
          balanced: "Equilibrato",
          aggressive: "Aggressivo",
        },
        categories: {
          Azioni: {
            label: "Azioni",
            description:
              "Per far crescere i tuoi risparmi nel lungo periodo investendo nelle migliori aziende globali.",
          },
          Obbligazioni: {
            label: "Obbligazioni",
            description:
              "Per proteggere il capitale e ridurre la volatilita complessiva del portafoglio.",
          },
          "Materie prime": {
            label: "Materie prime",
            description:
              "Per diversificare con asset reali che proteggono in scenari estremi.",
          },
          Crypto: {
            label: "Crypto",
            description:
              "Esposizione satellite ad alta volatilità, mantenuta entro un limite ridotto del portafoglio.",
          },
          "Prodotti strutturati": {
            label: "Prodotti strutturati",
            description:
              "Certificati e altri strumenti con rendimento e rischio legati a condizioni contrattuali specifiche.",
          },
          Liquidita: {
            label: "Liquidità",
            description:
              "Comprende gli strumenti monetari e il contante disponibile nel portafoglio.",
          },
        },
        needs: {
          Crescita: {
            label: "Crescita",
            description:
              "Per far crescere i tuoi risparmi con un nucleo orientato al lungo periodo.",
          },
          Risparmio: {
            label: "Risparmio",
            description:
              "Per proteggere il capitale e accompagnare spese e obiettivi piu vicini.",
          },
          "Integrazione del reddito": {
            label: "Integrazione del reddito",
            description:
              "Per mantenere flessibilita, diversificazione e continuita nel tempo.",
          },
        },
        mainTipBefore:
          "Il numero di strumenti non misura da solo la diversificazione. Le viste",
        mainTipStrong: "geografica e settoriale",
        mainTipAfter:
          "mostrano le esposizioni sottostanti e aiutano a riconoscere eventuali sovrapposizioni.",
        geographicTitle: "Distribuzione geografica",
        geographicSubtitle: "Esposizione regionale look-through degli strumenti azionari",
        sectorTitle: "Distribuzione settoriale",
        sectorSubtitle: "Allocazione per settore degli strumenti azionari",
        readingTip:
          "La lettura geografica e settoriale aiuta a capire dove si concentra davvero il portafoglio, oltre al nome dei singoli ETF.",
        productCost: {
          title: "Costo annuo stimato dei prodotti",
          annualRate: "Incidenza annua rilevata",
          annualAmount: "Stima sul capitale iniziale",
          coverage: "Copertura del dato",
          unavailable: "Costo non ancora disponibile per gli strumenti selezionati.",
          note:
            "Stima ponderata sui costi correnti disponibili; l'importo usa il capitale iniziale salvato. Non include commissioni di negoziazione, spread, imposte o costi di consulenza.",
        },
      },
      healthCheck: {
        kicker: "Check automatico",
        title: "Salute del portafoglio",
        automatic: "Auto",
        scoreAria: "Portfolio Health Score",
        everyDays: "Controllo automatico ogni {days} giorni",
        routingNote:
          "Se emerge un punto da verificare, ti portiamo al passo piu utile: diagnosi o ribilanciamento.",
        lastCheck: "Ultimo check",
        nextCheck: "Prossimo",
        unavailableTitle: "Health Check non disponibile",
        unavailableBody:
          "Lo stato automatico comparira appena il backend avra calcolato il prossimo controllo del portafoglio.",
        lockedTitle: "Disponibile con Premium",
        premiumBadge: "Premium",
        status: {
          healthy: "Molto buona",
          watch: "Buona, da monitorare",
          attention: "Da migliorare",
          critical: "Richiede attenzione",
        },
        statusSummary: {
          healthy: "La struttura complessiva del portafoglio è solida.",
          watch: "La struttura è buona, con alcuni aspetti da monitorare.",
          attention: "Sono presenti aspetti che richiedono una verifica.",
          critical: "Il portafoglio richiede una verifica approfondita.",
        },
        findings: {
          none: "Nessun aspetto prioritario rilevato.",
          one: "Abbiamo rilevato 1 aspetto da approfondire.",
          many: "Abbiamo rilevato {count} aspetti da approfondire.",
        },
        findingLabel: "Da verificare",
        riskTitle: "Rischio complessivo",
        riskHelp:
          "Indica il livello di oscillazione della composizione ed è distinto dalla salute del portafoglio.",
        actions: {
          diagnosis: "Vedi diagnosi completa",
          rebalance: "Valuta ribilanciamento",
        },
        driverTitles: {
          profile_changed: "Profilo investitore aggiornato",
          risk_profile_mismatch: "Coerenza con il profilo",
          user_directed_risk_override: "Scelta di rischio personale",
          allocation_drift: "Pesi da riallineare",
          high_concentration: "Concentrazione del portafoglio",
          high_currency_exposure: "Esposizione valutaria",
          high_market_risk: "Esposizione azionaria",
          data_coverage: "Copertura dei dati",
        },
        drivers: {
          portfolio_ok: "Il portafoglio risulta coerente con i principali controlli.",
          profile_changed:
            "Il profilo investitore e cambiato dopo l'ultimo aggiornamento del portafoglio.",
          risk_profile_mismatch:
            "Il rischio del portafoglio non e perfettamente allineato al profilo.",
          user_directed_risk_override:
            "Hai scelto esplicitamente un portafoglio 100% azionario oltre il livello indicato dal profilo.",
          allocation_drift:
            "I pesi del portafoglio si sono allontanati dal riferimento iniziale.",
          high_concentration:
            "La concentrazione su pochi strumenti merita una verifica.",
          good_diversification:
            "La diversificazione tra strumenti e ben distribuita.",
          high_currency_exposure:
            "L'esposizione valutaria fuori dalla valuta base e significativa.",
          high_market_risk:
            "La quota azionaria e alta rispetto al profilo di riferimento.",
          data_coverage:
            "Alcuni dati degli strumenti sono incompleti o poco leggibili.",
          good_data_coverage:
            "I dati degli strumenti sono completi per il controllo automatico.",
        },
      },
      instruments: {
        tipBefore:
          "I costi dei prodotti incidono sul rendimento nel tempo. Clicca",
        tipStrong: "Apri scheda",
        tipAfter: "per confrontare costi e performance di ciascuno.",
        executionNote:
          "Gli importi corrispondono alle quote intere calcolate. Il denaro rimanente è incluso nella liquidità.",
        weight: "Peso",
        weightHelp: "Il peso indica la quota del capitale totale. Il totale include la liquidità.",
        weightUnavailable: "Peso non disponibile: gli importi del portafoglio sono incompleti o non coerenti con il capitale totale.",
        residualCash: "Liquidità residua",
        residualCashHelp: "Contante rimasto dopo il calcolo delle quote intere.",
        totalWeight: "Totale",
        columns: {
          name: "Nome",
          composition: "Composizione",
          need: "Bisogno",
          investedAmount: "Importo",
        },
        tags: {
          corporate: "Corporate",
          inflation: "Inflazione",
        },
        openSheet: "Apri scheda",
        fallbackName: "Strumento",
      },
      performance: {
        title: "Performance portafoglio",
        subtitle: "Valore reale delle quantita salvate.",
        base: "Base",
        coverage: "Copertura",
        updated: "Aggiornato",
        created: "Creato",
        loading: "Caricamento performance...",
        unavailable: "Performance non disponibile.",
        metrics: {
          invested: "Capitale investito",
          current: "Valore attuale",
          totalReturn: "Rendimento totale",
        },
        growthTitle: "Crescita nel tempo",
        growthSubtitle: "Range, copertura e contributori principali.",
        detailTitle: "Dettaglio per strumento",
        detailSubtitle: "Prezzi, valuta e rendimento dei singoli asset.",
        pacPlan: {
          title: "Piano di accumulo",
          periodicContribution: "Versamento periodico",
          edit: "Modifica nel profilo",
          frequency: {
            monthly: "mese",
            quarterly: "trimestre",
            yearly: "anno",
          },
        },
      },
      actions: {
        advancedTitle: "Strumenti avanzati",
        advancedBody: "Funzioni extra per rivedere o approfondire la proposta.",
        printTitle: "Condividi la proposta",
        printBody:
          "Crea un PDF completo su carta intestata UNMATT con tutte le sezioni della proposta riportate per esteso.",
        printAction: "Crea PDF proposta",
        rebalance: "Ribilancia",
        rebalanceBody: "Riallinea un portafoglio gia salvato.",
        contribution: "Investi nuova liquidita",
        contributionBody:
          "Distribuisci un nuovo versamento per avvicinarti ai pesi target, senza vendere.",
        rebalanceAvailabilityBody:
          "Disponibile subito. Per i portafogli recenti ti consigliamo quando attendere; ogni proposta generata resta consultabile per 30 giorni.",
        adapt: "Modifica portafoglio",
        adaptBody:
          "Modifica strumenti e importi, investi nuova liquidità o prepara una variante guidata.",
        analysis: "Diagnosi",
        analysisBody: "Leggi rischi e punti da monitorare.",
        diagnosisAvailabilityBody:
          "Disponibile subito. La diagnosi generata resta consultabile per 30 giorni.",
        savedState: "Gia disponibile",
        diagnosisSavedTitle: "Diagnosi salvata",
        diagnosisSavedBody:
          "Apri l'ultima analisi. Nuova generazione tra {days} giorni.",
        rebalanceSavedTitle: "Ribilanciamento salvato",
        rebalanceSavedBody:
          "Apri l'ultima proposta. Nuovo calcolo tra {days} giorni.",
        cachedResult: "Risultato salvato",
        openSaved: "Apri",
        daysRemaining: "Tra {days}g",
        cachedTooltip:
          "Il portafoglio non e cambiato: apriamo l'ultimo risultato salvato. La nuova elaborazione torna disponibile alla scadenza o se modifichi il portafoglio.",
        premiumBadge: "Premium",
        lockedTitle: "Disponibile con Premium",
        warningTitle: "Importante",
        warningBody:
          "i rendimenti passati non garantiscono quelli futuri. Questa proposta e costruita sulle tue preferenze e sul contesto attuale, ma non costituisce consulenza finanziaria. Unmatt non esegue nulla automaticamente: ogni azione richiede la tua conferma.",
        resetConfirm: "Confermi che vuoi eliminare il portafoglio?",
        resetConfirmMultiple: "Confermi che vuoi eliminare il portafoglio?",
        resetCancel: "Annulla",
        resetProceed: "Procedi",
        resetDeleting: "Elimino portafoglio...",
        resetCurrent: "Elimina questo portafoglio",
        reset: "Elimina portafoglio",
      },
      analysis: {
        intro:
          "Scegli una vista per leggere esposizioni, concentrazioni e trade-off senza perdere il contesto del portafoglio.",
        tabs: {
          allocation: "Allocazione",
          risk: "Rischio",
          drivers: "Driver",
          complete: "Completa",
        },
        allocationTabs: {
          type: "Tipo",
          currency: "Valute",
        },
        assetLabels: {
          Equities: "Azioni",
          Bonds: "Obbligazioni",
          Commodities: "Materie prime",
          Crypto: "Crypto",
          Cash: "Componente monetaria",
        },
        riskLabels: {
          Low: "Basso",
          Medium: "Medio",
          High: "Alto",
        },
        dataSources: {
          title: "Composizione recuperata da una scheda alternativa",
          body: "Usiamo dati dello stesso ETF perché la scheda corrente è incompleta. La composizione può essere parziale o datata; i prezzi restano quelli della quotazione corrente.",
          recordUpdated: "Scheda del fornitore aggiornata",
          dateUnavailable: "data non disponibile",
          dateHelp: "La data si riferisce alla scheda del fornitore, non certifica l'aggiornamento di tutte le partecipazioni.",
        },
        common: {
          updating: "Sto aggiornando...",
          mapped: "Titoli mappati",
          read: "Titoli letti",
          unavailable: "non disponibili",
          coverageWeights: "Copertura pesi validi",
          noData: "Dati non disponibili.",
          base: "base",
          riskSnapshot: "Sintesi rischio",
          weight: "Peso",
          holdings: "Strumenti",
          share: "Quota",
          bucket: "Fascia",
          instrument: "Strumento",
          openSheet: "Apri scheda",
        },
        assetType: {
          title: "Mix per asset class",
          tooltip:
            "Mostra come il peso totale del portafoglio e diviso tra azioni, obbligazioni, materie prime e liquidita. Se una fetta vale il 60%, significa che circa il 60% del portafoglio e esposto a quella asset class. Serve a leggere la struttura del portafoglio, non a prevedere i rendimenti di breve periodo.",
          center: "Allocazione",
          ariaLabel: "Grafico allocazione asset",
        },
        riskAllocation: {
          title: "Peso per fascia di rischio",
          tooltip:
            "Raggruppa i titoli in base alla volatilita storica, cioe a quanto i prezzi hanno teso a muoversi nel tempo. Un bucket High piu grande significa che una parte piu ampia del portafoglio ha mostrato oscillazioni piu ampie. Misura la variabilita dei prezzi, non la probabilita di perdita.",
          description:
            "Distribuzione per fasce di rischio calcolata dalla volatilita annualizzata dei singoli asset.",
          center: "Rischio",
          unavailable: "Dati volatilita non disponibili.",
          ariaLabel: "Grafico allocazione rischio",
        },
        currency: {
          title: "Mappa valutaria",
          tooltip:
            "Mostra a quali valute sono esposti i titoli del portafoglio. Se USD o un'altra valuta diversa da quella base pesa molto, i movimenti del cambio possono incidere in modo rilevante oltre alla performance dell'asset. Queste percentuali descrivono l'esposizione valutaria, non i saldi di cassa.",
          descriptionBefore:
            "Esposizione valutaria calcolata dai holdings (valuta strumento). Valuta base:",
          currency: "Valuta",
          base: "Base",
          ariaLabel: "Grafico esposizione valutaria",
        },
        investmentFactors: {
          title: "Stile fattoriale",
          subtitle: "Lettura indicativa dello stile del portafoglio",
          tooltip:
            "Mostra il mix di stile del portafoglio attraverso cinque fattori comuni. Growth indica esposizione a societa valutate per una crescita attesa piu alta, Value a societa piu convenienti o piu mature, Quality a aziende con bilanci piu solidi e utili piu stabili, Small Cap a societa di dimensioni piu piccole, e Income a esposizioni orientate a dividendi o cedole. Ogni percentuale descrive un peso di stile, non una previsione ne un punteggio.",
          coverage: "Copertura fattori",
          breakdown: "Ripartizione per fattore",
          unavailable: "Fattori non disponibili al momento.",
          ariaLabel: "Grafico fattori di investimento",
          factorLabels: {
            growth: "Crescita",
            value: "Valore",
            quality: "Qualita",
            smallCap: "Small cap",
            income: "Reddito",
          },
        },
        macro: {
          title: "Sensibilità macro",
          subtitle: "Lettura indicativa dell'esposizione ai cicli di mercato",
          tooltip:
            "Riassume quanto il portafoglio tende a comportarsi in modo piu ciclico oppure piu difensivo. Cyclical indica asset che in genere beneficiano di piu della crescita economica e delle fasi di mercato risk-on; Defensive indica asset che di solito resistono meglio in fasi di crescita piu debole o di mercato risk-off. Queste percentuali descrivono una sensibilita del portafoglio, non una performance garantita in uno scenario specifico.",
          coverage: "Copertura macro",
          breakdown: "Ripartizione macro",
          unavailable: "Esposizione macroeconomica non disponibile al momento.",
          fallbackError: "Analisi macroeconomica non disponibile.",
          ariaLabel: "Grafico esposizione macroeconomica",
        },
        sector: {
          title: "Allocazione settoriale",
          tooltip:
            "Mostra quali settori economici guidano il portafoglio, per esempio Tecnologia, Finanza o Salute. Se un settore pesa molto piu degli altri, il portafoglio puo essere piu sensibile al ciclo degli utili, alla regolamentazione o alle valutazioni di quel settore. E utile per individuare concentrazioni anche quando sono distribuite su piu fondi.",
          coverage: "Copertura settori (holdings validi)",
          breakdown: "Distribuzione per settore",
          unavailable: "La distribuzione per settore non e ancora disponibile.",
          fallbackError: "Non sono riuscito a calcolare l'allocazione settoriale.",
        },
        xray: {
          title: "X-Ray del portafoglio",
          subtitle: "Cosa possiedi davvero attraverso ETF e azioni",
          tooltip:
            "Apre gli ETF azionari e combina le loro partecipazioni con le azioni detenute direttamente. Le esposizioni e le sovrapposizioni sono stime basate sulle composizioni disponibili e possono essere parziali.",
          coverage: "Copertura della componente azionaria",
          coverageNote:
            "La copertura indica quanta parte della componente azionaria e rappresentata dalle partecipazioni disponibili.",
          calculated: "Calcolato il",
          etfsAnalyzed: "ETF analizzati",
          directStocks: "azioni dirette",
          companies: "Principali esposizioni effettive",
          company: "Società",
          direct: "Diretta",
          throughEtfs: "Tramite ETF",
          total: "Totale",
          concentration: "Concentrazione nascosta",
          top5: "Prime 5 società",
          top10: "Prime 10 società",
          overlap: "Sovrapposizione tra ETF",
          overlapEstimate: "Sovrapposizione stimata",
          sharedCompanies: "società condivise",
          partialData:
            "Stima sulle partecipazioni disponibili: i valori non coperti non vengono inventati.",
          noCompanies:
            "Non sono disponibili partecipazioni societarie sufficienti. Lo X-Ray si applica principalmente ad azioni ed ETF azionari.",
          noOverlap:
            "Nessuna sovrapposizione rilevabile tra gli ETF azionari analizzati.",
          fallbackError: "Non sono riuscito a calcolare lo X-Ray del portafoglio.",
        },
        geography: {
          title: "Mappa geografica",
          tooltip:
            "Mostra le regioni a cui il portafoglio e economicamente esposto. Se Nord America o Europa hanno un peso elevato, la performance sara piu legata a quei mercati e a quelle economie. E un'esposizione look-through dei sottostanti, non il Paese di quotazione dell'ETF.",
          coverage: "Copertura geografica",
          areaBreakdown: "Ripartizione per area",
          areaUnavailable: "La ripartizione per area non e ancora disponibile.",
          topRegions: "Regioni principali",
          region: "Regione",
          regionsUnavailable: "Le regioni principali non sono ancora disponibili.",
          fallbackError: "Non sono riuscito a calcolare l'allocazione geografica.",
        },
        liquidity: {
          title: "Liquidità operativa",
          tooltip:
            "Stima quanto e facile comprare o vendere i titoli usando prezzo e volume medio di scambio. Una liquidita piu alta di solito implica spread piu stretti ed esecuzione piu semplice; una liquidita piu bassa puo voler dire spread piu larghi o uscite piu lente. Questi valori descrivono la negoziabilita, non la qualita dell'investimento ne il rendimento atteso.",
          coverage: "Copertura liquidita",
          buckets: "Fasce di liquidita",
          bucketUnavailable: "Le fasce di liquidita non sono ancora disponibili.",
          perInstrument: "Liquidita per strumento",
          averageDailyTurnover: "Controvalore medio giornaliero",
          perInstrumentUnavailable:
            "La liquidita per strumento non e ancora disponibile.",
          instrumentsSuffix: "strumenti",
          fallbackError: "Non sono riuscito a calcolare l'analisi di liquidita.",
        },
        volatility: {
          title: "Volatilità (1 anno)",
          subtitlePrefix: "Finestra mobile",
          subtitleJoin: " giorni · annualizzata",
          tooltip:
            "Misura quanto il portafoglio e i singoli titoli si sono mossi storicamente al rialzo e al ribasso. Una volatilita piu alta indica oscillazioni tipicamente piu ampie nel tempo, quindi un percorso che puo risultare meno stabile. Riflette l'intensita dei movimenti passati, non il rendimento atteso e non una garanzia di perdite future.",
          portfolioVolatility: "Volatilita del portafoglio",
          profile: "profilo",
          perInstrument: "Volatilita per strumento",
          volAnn: "Volatilità ann.",
          unavailableByInstrument:
            "I dati di volatilita per strumento non sono ancora disponibili.",
          diag: "Portafoglio (diagonale)",
          skipped: "Strumenti non inclusi nel calcolo",
          mostVolatile: "Strumenti piu volatili",
          threshold: "Soglia",
          thresholdDescription:
            "Mostra i titoli con volatilita annualizzata sopra soglia.",
          noHighVolatility: "Nessun asset sopra la soglia del",
          fallbackError: "Non sono riuscito a calcolare la volatilita della proposta.",
          bands: {
            low: "Volatilita bassa",
            normal: "Volatilita normale",
            high: "Volatilita alta",
            very_high: "Volatilita molto alta",
          },
        },
      },
      assistant: {
        quickQuestions: [
          "Cosa contiene questo portafoglio?",
          "Quanto rischio sto prendendo?",
          "Come leggo l'esposizione valutaria?",
          "Quali sono i punti di forza?",
          "Cosa devo monitorare?",
        ],
        initial:
          "Posso aiutarti a leggere questa proposta. Ti rispondo su struttura, rischio, valute, holdings e aspetti da monitorare. Per una seconda lettura umana, usa Esperto.",
        placeholder:
          "Esempio: quanto rischio sto prendendo? oppure: cosa contiene questo portafoglio?",
        fallback:
          "Posso aiutarti solo a leggere questa proposta. Se vuoi una revisione umana, apri Esperto.",
        network:
          "In questo momento non riesco a rispondere. Se hai bisogno di una seconda lettura, apri Esperto.",
        title: "Chiedi sulla proposta",
        subtitle:
          "Risposte guidate e controllate. Per una revisione umana, passa da Esperto.",
        close: "Chiudi chat",
        assistantLabel: "Lettura guidata",
        userLabel: "Tu",
        academy: "Vai in Academy",
        loading: "Sto preparando una risposta sulla tua proposta...",
        hint:
          "Max 180 caratteri. Tema: struttura, rischio, valute, holdings, attenzioni.",
        ask: "Invia",
        contactAdvisor: "Richiedi revisione umana",
        collapsed: "Assistente",
      },
      chartTooltip: {
        ariaLabel: "Spiegazione grafico",
      },
      drawer: {
        detailTitle: "Dettaglio strumento",
        close: "Chiudi",
        isin: "ISIN",
        ticker: "Ticker",
        loading: "Carico i dati asset...",
        accumulation: "Accumulazione",
        distribution: "Distribuzione",
        range: "Range",
        beta: "Beta",
        marketCap: "Capitalizzazione",
        lastDividend: "Ultimo dividendo",
        dividendYield: "Rendimento da dividendi",
        earningsPerShare: "Utile per azione",
        peRatio: "Rapporto prezzo/utili",
        profitMargin: "Margine di profitto",
        returnOnEquity: "Rendimento del capitale proprio",
        movingAverage50: "Media mobile 50 giorni",
        movingAverage200: "Media mobile 200 giorni",
        fundAssets: "Patrimonio del fondo",
        distributionYield: "Rendimento distribuzioni",
        launchDate: "Data di lancio",
        issuer: "Emittente",
        benchmark: "Indice di riferimento",
        distributionFrequency: "Frequenza distribuzioni",
        domicile: "Domicilio",
        ongoingCharge: "Costo corrente",
        holdingsCount: "Numero di componenti",
        fundCategory: "Categoria fondo",
        minMax52: "Min/max a 52 settimane",
        description: "Descrizione",
        categories: "Categorie",
        profileTitle: "Profilo asset",
        identifiersTitle: "Identificativi",
        factsTitle: "Dati principali",
        classificationTitle: "Classificazione",
        locationTitle: "Sede e contatti",
        companyName: "Nome societa",
        symbol: "Simbolo",
        currency: "Valuta",
        distributionPolicy: "Politica di distribuzione",
        exchangeCode: "Codice mercato",
        exchangeFullName: "Nome mercato",
        exchange: "Mercato",
        volume: "Volume",
        employees: "Dipendenti",
        sector: "Settore",
        industry: "Industria",
        country: "Paese",
        isEtf: "ETF",
        isAdr: "ADR",
        isFund: "Fondo",
        activelyTrading: "Scambiato attivamente",
        address: "Indirizzo",
        city: "Citta",
        state: "Stato",
        zip: "ZIP",
        fullAddress: "Indirizzo completo",
        phone: "Telefono",
        website: "Sito web",
        profileUnavailable: "Impossibile caricare i dettagli dello strumento.",
        priceTrend: "Andamento del prezzo",
        priceTrendFallback: "Andamento prezzi dello strumento",
        asOf: "aggiornato al",
        points: "punti",
        lastClose: "Ultima chiusura",
        periodPerformance: "Performance del periodo",
        periodPerformanceFrom: "dal",
        periodPerformanceTo: "al",
        chartUnavailable: "Grafico non disponibile",
        whyTitle: "Perche e nel tuo portafoglio",
        need: "Bisogno",
        coherentFallback: "Strumento coerente con il piano.",
        amount: "Importo",
        yes: "si",
        no: "no",
      },
    },
    portfolioImport: {
      page: {
        eyebrow: "Importa portafoglio esistente",
        title: "Scegli come vuoi importarlo",
        intro:
          "Carica un estratto broker o inserisci gli ISIN manualmente: prima controlli i dati, poi creiamo il portafoglio.",
        fileTitle: "File generico",
        fileHelper:
          "Carica un CSV, TXT, PDF oppure fino a 5 screenshot: estraiamo ISIN, importi e valute e ti facciamo rivedere tutto.",
        csvTitle: "CSV broker",
        csvHelper:
          "Importazione da file non ancora attiva. Presto potrai caricare un export CSV del broker.",
        pdfTitle: "PDF broker",
        pdfHelper:
          "Importazione da file non ancora attiva. Presto potrai caricare un PDF del broker.",
        manualTitle: "ISIN per ISIN",
        manualHelper:
          "Inserisci una posizione alla volta quando hai gia ISIN, importo e valuta.",
        comingSoon: "Coming soon",
      },
      fileForm: {
        loaderTitle: "Sto leggendo il portafoglio",
        loaderSubtitle:
          "Estraggo ISIN, importi e valute. Prima di proseguire potrai correggere ogni riga.",
        dashboard: "Vai alla Dashboard",
        eyebrow: "Upload intelligente",
        intro:
          "Va bene anche un file non perfetto: l'importante e che contenga le posizioni del portafoglio.",
        baseCurrency: "Valuta base",
        uploadLabel: "File o screenshot del portafoglio",
        uploadHint:
          "Un CSV, TXT o PDF, oppure fino a 5 screenshot PNG/JPG. Limite totale 8 MB. PDF scansionati e immagini vengono letti con AI.",
        extract: "Estrai posizioni",
        extracting: "Estrazione in corso...",
        selectedFile: "File selezionato",
        selectedFiles: "File selezionati",
        removeFile: "Rimuovi",
        extractedTitle: "Posizioni estratte",
        extractedTotal: "Totale estratto",
        extractedFallback:
          "Ho estratto le posizioni leggibili dal file. Controlla ISIN, importo e valuta prima dell'analisi.",
        reviewEyebrow: "Review estrazione",
        reviewIntro:
          "Controlla le righe lette dal file. Puoi correggere ISIN, importi e valuta prima di analizzare il portafoglio.",
        warningsTitle: "Da controllare",
        model: "Modello",
        lowConfidence: "Lettura da verificare.",
        errors: {
          noFile: "Scegli un file da importare.",
          tooManyScreenshots: "Puoi caricare fino a 5 screenshot.",
          mixedFiles:
            "Carica un solo CSV, TXT o PDF, oppure seleziona soltanto screenshot PNG/JPG.",
          filesTooLarge:
            "I file selezionati superano il limite totale di 8 MB.",
          noHoldings:
            "Non ho trovato posizioni con ISIN nel file. Puoi provare un altro estratto o inserirle manualmente.",
          invalidResponse: "Risposta non valida.",
          extractFailed: "Non sono riuscito a leggere il file.",
          network: "Connessione non disponibile. Riprova tra un momento.",
        },
      },
      form: {
        loaderTitle: "Sto analizzando il portafoglio importato",
        loaderSubtitle:
          "Recupero i dati dei titoli e preparo una review iniziale del portafoglio importato.",
        dashboard: "Vai alla Dashboard",
        eyebrow: "Posizioni manuali",
        intro:
          "Inserisci una riga per ogni posizione che vuoi far leggere: ISIN, importo e valuta. Analizziamo il portafoglio esistente e ti proponiamo una versione migliorata partendo da quello che hai gia.",
        baseCurrency: "Valuta base",
        isinInvalid: "ISIN non valido. Controlla formato e codice finale.",
        instrumentLabel: "Strumento",
        amountLabel: "Importo",
        amountPlaceholder: "1000",
        amountInvalid: "Importo non valido. Usa un numero positivo.",
        currencyLabel: "Valuta",
        currencyInvalid: "Valuta non valida. Usa un codice a 3 lettere.",
        remove: "Rimuovi",
        addRow: "Aggiungi posizione",
        analyze: "Analizza portafoglio",
        analyzing: "Analisi in corso...",
        back: "Torna al portafoglio",
        errors: {
          empty: "Inserisci almeno una posizione completa con ISIN, importo e valuta.",
          partial:
            "Controlla le righe incomplete o non valide: ogni posizione deve avere ISIN valido, importo positivo e valuta.",
          minimumAmount:
            "Per analizzare il portafoglio serve un importo di almeno {amount}. Con importi inferiori non riusciamo a costruire una lettura affidabile.",
          invalidResponse: "Risposta non valida.",
          analyzeFailed: "Non sono riuscito ad analizzare il portafoglio.",
          network: "Connessione non disponibile. Riprova tra un momento.",
        },
      },
      review: {
        defaults: {
          summary:
            "Abbiamo letto il portafoglio importato e preparato una prima direzione di miglioramento.",
          headline:
            "Lettura iniziale pronta: vediamo cosa regge e dove il portafoglio e piu esposto.",
          position: "Posizione",
          readableBase:
            "La struttura è semplice e permette di vedere chiaramente il peso di ogni posizione.",
          readablePortfolio:
            "Il portafoglio contiene già elementi utili: è possibile rivedere i pesi senza ripartire da zero.",
          missingStable:
            "Va verificato se la quota ridotta di obbligazioni e liquidità è intenzionale.",
          missingBalance:
            "Va verificato se i pesi delle diverse categorie rispecchiano il risultato desiderato.",
          firstMoveConcentration:
            "Controlla il peso delle posizioni principali e valuta se è intenzionale.",
          firstMoveCore:
            "Rivedi i pesi e verifica che ogni categoria abbia una funzione chiara.",
          proposalIntro:
            "Se vuoi, da qui possiamo costruire una proposta piu ordinata e coerente con questa base di partenza.",
          proposalIntroPrefix:
            "Se vuoi, da qui possiamo costruire una proposta per",
          listAnd: "e",
          strengthsFallback:
            "Il portafoglio mostra almeno una base leggibile e coerente da cui partire, anche se la fotografia completa resta migliorabile.",
          weaknessesFallback:
            "Non sono emersi punti critici forti: il portafoglio appare leggibile, pur restando migliorabile in base a rischio e diversificazione.",
        },
        severity: {
          high: "Critico",
          medium: "Medio",
          low: "Stabile",
          info: "Informazione",
        },
        reading: {
          verify: "Lettura da verificare",
          reliable: "Lettura affidabile",
          complete: "Lettura completa",
          verifyNote:
            "Alcuni strumenti non sono stati letti in modo completo: i segnali qui sotto vanno interpretati con piu cautela.",
          reliableOne:
            "Una posizione è stata classificata usando i dati di mercato: importo e peso importati non sono stati modificati.",
          reliableMany:
            "posizioni sono state classificate usando i dati di mercato: importi e pesi importati non sono stati modificati.",
          completeNote: "Tutte le posizioni risultano lette in modo coerente.",
        },
        signals: {
          concentration: "Peso delle posizioni più grandi",
          concentrationNote: "Peso delle posizioni importate",
          firstPosition: "Posizione maggiore",
          firstThree: "prime 3",
          defensive: "Obbligazioni e liquidità",
          defensiveBreakdown: "Obbligazioni {bonds} · Liquidità {cash}",
          currencyRisk: "Strumenti quotati in altre valute",
          currencyLow: "0%",
          foreignQuotedNote:
            "Valuta principale: {currency}. La valuta di quotazione non coincide necessariamente con il rischio cambio effettivo rispetto a {baseCurrency}.",
          baseQuotedNote:
            "Gli strumenti risultano quotati nella valuta base {baseCurrency}.",
        },
        focus: {
          concentration: "ridurre la dipendenza da poche posizioni",
          stability: "verificare la quota di obbligazioni e liquidità",
          currency: "verificare gli strumenti quotati fuori dalla valuta base",
        },
        empty: {
          eyebrow: "Importa portafoglio",
          title: "Nessuna lettura disponibile",
          body:
            "Prima completa l'import del portafoglio: qui ti mostreremo una lettura iniziale utile anche senza proseguire subito con la proposta.",
          back: "Torna all'import",
        },
        loader: {
          proposalTitle: "Sto creando la proposta",
          proposalSubtitle:
            "Parto dalla review importata, genero la proposta completa e poi la salvo nel portfolio standard.",
          importTitle: "Sto importando il portafoglio",
          importSubtitle:
            "Verifico prezzi, valute e quantità e salvo le posizioni così come le hai importate.",
          allEquityTitle: "Sto creando la versione 100% azionaria",
          allEquitySubtitle:
            "Parto dal portafoglio importato e genero una nuova proposta con target strategico 100% azioni.",
          dashboard: "Vai alla Dashboard",
        },
        page: {
          eyebrow: "Importa portafoglio",
          title: "Abbiamo letto il tuo portafoglio",
          intro:
            "Qui trovi una lettura semplice della struttura importata. Il profilo, l'obiettivo e gli altri vincoli vengono applicati soltanto se chiedi di generare una nuova proposta.",
          updatedAt: "Lettura aggiornata al",
          initialJudgment: "In sintesi",
          importedPortfolio: "Portafoglio importato",
          baseCurrency: "Valuta base",
          readPositions: "Posizioni lette",
          importedTotal: "Totale importato",
          initialReading: "Lettura del portafoglio",
          operationalSummary: "Indicazioni principali",
          operationalIntro:
            "Se ti fermassi qui, questi sono i tre messaggi piu utili da portarti via.",
          strengths: "Cosa funziona",
          weaknesses: "Cosa controllare",
          topPositions: "Prime posizioni lette",
          importedPositions: "Posizioni importate",
          importedPositionsIntro:
            "Le elenchiamo tutte cosi puoi controllare ISIN, importi e valute prima di proseguire.",
          excludedPositions: "Posizioni ignorate",
          excludedPositionsIntro:
            "Queste righe non sono state incluse perché l’ISIN non è valido oppure lo strumento non è disponibile nei nostri sistemi. Puoi proseguire con le altre posizioni.",
          weight: "Peso",
          continueTitle: "Se vuoi proseguire",
          continueBody:
            "Puoi salvare il portafoglio così com'è oppure chiedere a Unmatt di proporre una versione più ordinata.",
          importAsIsTitle: "Importa così com'è",
          importAsIsBody:
            "Salviamo ISIN, importi e pesi letti, senza ribilanciare. Prima controlliamo che i dati di mercato siano disponibili.",
          importAsIsWholeShareBlocked:
            "Alcune righe non comprano nemmeno una quota intera:",
          importAsIsWholeShareMinimum:
            "{instrument}: serve circa {amount}",
          importAsIs: "Importa senza modifiche",
          improveTitle: "Genera una nuova versione",
          improveBody:
            "Usiamo il portafoglio importato come base e generiamo una proposta più bilanciata e coerente con il tuo profilo di rischio. Alcune posizioni possono essere sostituite o escluse e saranno indicate nella proposta.",
          improveWholeShareHint:
            "Qui Unmatt può sostituire o ridurre gli strumenti troppo costosi per questo importo.",
          improve: "Proposta di Unmatt",
          allEquityTitle: "Oppure scegli 100% azionario",
          allEquityBody:
            "Generiamo una nuova proposta interamente azionaria, indipendentemente dal tuo profilo e dalle informazioni importate. Il portafoglio originale non viene salvato come tale.",
          allEquityAction: "Scegli 100% azionario",
          allEquityModalEyebrow: "Conferma esplicita",
          allEquityModalTitle: "Confermi la nuova versione 100% azionaria?",
          allEquityModalBody:
            "Il tuo profilo investitore non verra modificato. La nuova proposta avra target strategico 100% azioni, senza obbligazioni, materie prime o liquidita strategica, anche se il portafoglio importato o le tue esigenze suggeriscono maggiore prudenza. Il valore puo subire oscillazioni e perdite rilevanti; eventuale liquidita residua potra dipendere solo dall'acquisto di quote intere.",
          allEquityCancel: "Annulla",
          allEquityConfirm: "Confermo il 100% azionario",
          back: "Torna indietro",
          continue: "Continua con proposta",
        },
        setup: {
          eyebrow: "Nuova proposta · Impostazioni del portafoglio",
          title: "Obiettivo e orizzonte di questo portafoglio",
          body: "Indica a cosa serve questo capitale e per quanto tempo pensi di investirlo. Queste risposte riguardano il portafoglio e sono separate dal questionario del tuo profilo investitore.",
          selectedMode: "Proposta scelta",
          allEquityMode: "100% azionario",
          allEquityPending: "Dopo queste domande ti chiederemo di confermare la scelta del 100% azionario. La generazione partirà soltanto dopo la conferma finale.",
          proposalPending: "Con Continua genereremo la proposta di Unmatt usando queste impostazioni e il tuo profilo investitore.",
          back: "Indietro",
          continue: "Continua",
          loadingProfile: "Verifica del profilo investitore…",
          profileMissing: "Per generare la proposta serve il questionario del profilo investitore completo. Le risposte di questo portafoglio saranno conservate quando tornerai qui.",
          questionnaire: "Completa il questionario",
          profileError: "Non è stato possibile verificare il profilo investitore. Riprova prima di continuare.",
          retry: "Riprova",
          changedContext: "Per procedere servono dati aggiornati. Rivedi le risposte e continua per generare una nuova proposta.",
          storageFailed: "Non è stato possibile conservare le risposte. Riprova senza chiudere questa pagina.",
        },
        verification: {
          instrument: "Strumento",
          status: "Verifica",
          verified: "Riconosciuto",
          partial: "Riconosciuto",
          fileOnly: "Controlla",
          fileSource: "Dal file",
          excluded: "Escluso",
          excludedReason: "ISIN non disponibile nei nostri sistemi.",
          universe: "Universo",
          profile: "Profilo",
          fx: "FX",
          noProvider: "Da controllare",
        },
        operational: {
          preserve: "Cosa funziona già",
          missing: "Cosa verificare",
          firstMove: "Primo passo possibile",
        },
        errors: {
          createFailed: "Non sono riuscito a creare la proposta.",
          importFailed: "Non sono riuscito a importare il portafoglio.",
          allEquityFailed:
            "Non è stato possibile registrare la conferma della nuova versione 100% azionaria. Conferma di nuovo la scelta.",
          portfolioLimitReached:
            "Hai già 2 portafogli salvati. Elimina un portafoglio prima di crearne un altro.",
          incompleteMarketData:
            "Non posso creare la proposta finche alcune posizioni importate non sono riconosciute o prezzabili. Controlla le righe segnate e riprova.",
          incompleteImportMarketData:
            "Non posso importare il portafoglio finche alcune posizioni non sono riconosciute o prezzabili. Controlla le righe segnate e riprova.",
          amountTooLow:
            "Importo troppo basso per salvare questo portafoglio con quote intere.",
          asImportedWholeShareUnavailable:
            "Alcune posizioni non sono acquistabili con quote intere con l'importo indicato. Aumenta gli importi o usa Migliora con Unmatt.",
          minimumImportAmount:
            "Per proseguire serve un importo di almeno {amount}. Con importi inferiori non riusciamo a salvare o migliorare il portafoglio in modo affidabile.",
          executableUniverseTooSmall:
            "Con questo importo non troviamo abbastanza alternative acquistabili per migliorare il portafoglio. Aumenta il capitale o importa solo gli strumenti acquistabili.",
          network: "Connessione non disponibile. Riprova tra un momento.",
        },
      },
    },
    portfolioRebalance: {
      noAction: {
        summary:
          "Portafoglio gia allineato con profilo e contesto attuale. In questa fase non e necessario un ribilanciamento strutturale.",
        body:
          "Non emergono criticita strutturali: mantieni l'impostazione corrente e prosegui con il monitoraggio periodico.",
        title: "Esito ribilanciamento",
        direction:
          "In questa fase non serve un ribilanciamento strutturale. Mantieni l'impostazione attuale e rivaluta piu avanti se cambiano contesto o profilo.",
      },
      loader: {
        suggestTitle: "Sto preparando il suggerimento di ribilanciamento",
        suggestSubtitle:
          "Analizzo struttura attuale, concentrazione e macro contesto.",
        savedTitle: "Carico il ribilanciamento salvato",
        savedSubtitle:
          "Apro direttamente l'ultima proposta ancora disponibile.",
        applyTitle: "Applico il ribilanciamento",
        applySubtitle:
          "Aggiorno il portafoglio con la proposta confermata.",
        backToProposal: "Torna alla proposal",
      },
      confirm: {
        title: "Avvia analisi di ribilanciamento?",
        body:
          "Analizzeremo il portafoglio attuale e proporremo piccoli aggiustamenti coerenti con il profilo investitore e il contesto macro. Nessuna modifica viene applicata senza una seconda conferma.",
        cancel: "Annulla",
        start: "Conferma e avvia",
      },
      recentPortfolio: {
        title: "Il portafoglio è ancora recente",
        body:
          "In genere è preferibile attendere fino al {date} prima di ribilanciarlo, per evitare modifiche premature.",
        back: "Torna al portafoglio",
        continue: "Continua comunque",
      },
      cache: {
        saved: "Proposta salvata",
        tooltip: "Nuova analisi disponibile dal",
      },
      page: {
        eyebrow: "Ribilanciamento",
        title: "Suggerimento di ribilanciamento",
        intro:
          "Il ribilanciamento serve a mantenere il portafoglio allineato al tuo profilo nel tempo: stessa direzione, pesi aggiornati. Prima avvii l'analisi, poi confermi eventuali modifiche.",
        explainerTitle: "Cos'e il ribilanciamento",
        explainerBody:
          "Con il tempo i pesi del portafoglio si spostano. Questa analisi propone aggiustamenti per riportare il mix in linea con rischio, orizzonte e contesto macro, senza cambiare automaticamente la tua proposta.",
        initialReading: "Lettura iniziale",
        monitorTitle: "Punti da monitorare",
        maintenanceTitle: "Messa a punto proposta",
        maintenanceBody:
          "Non emergono criticita strutturali: la proposta introduce solo piccoli aggiustamenti di allineamento.",
        monitorBody:
          "Non emergono criticita forti: il suggerimento punta soprattutto ad allineare meglio struttura e contesto macro.",
        proposedDirection: "Direzione proposta",
        baseCurrency: "Valuta base",
        positions: "Posizioni",
        total: "Totale",
        close: "Chiudi",
        confirmRebalance: "Conferma ribilanciamento",
        startAnalysis: "Avvia analisi",
      },
      errors: {
        suggestFailed:
          "Non sono riuscito a generare il suggerimento di ribilanciamento.",
        applyFailed: "Non sono riuscito ad applicare il ribilanciamento.",
        amountTooLow:
          "Importo troppo basso per applicare questa proposta con quote intere.",
        network: "Connessione non disponibile. Riprova tra un momento.",
        generic: "Errore durante il suggerimento di ribilanciamento.",
      },
      defaults: {
        summary:
          "Abbiamo letto il portafoglio attuale e preparato una proposta di ribilanciamento.",
      },
    },
    portfolioContribution: {
      page: {
        eyebrow: "Nuovo versamento",
        title: "Investi nuova liquidita",
        intro:
          "Distribuisci un nuovo versamento tra le posizioni esistenti per avvicinare il portafoglio ai pesi target, senza vendere.",
        back: "Torna alla proposta",
      },
      form: {
        title: "Quanto vuoi investire?",
        body:
          "Inserisci l'importo disponibile. Il calcolo usa i valori correnti delle posizioni e non modifica il portafoglio.",
        amount: "Nuova liquidita",
        submit: "Calcola distribuzione",
        loading: "Calcolo la distribuzione...",
      },
      result: {
        eyebrow: "Piano di distribuzione",
        title: "Dove destinare il nuovo versamento",
        currentValue: "Valore attuale",
        projectedValue: "Valore dopo il versamento",
        driftBefore: "Scostamento prima",
        driftAfter: "Scostamento dopo",
        outcome: "Esito del versamento",
        almostAligned: "Quasi allineato",
        driftReducedBy: "Scostamento ridotto di {value} p.p.",
        driftUnchanged: "Scostamento invariato",
        instrument: "Strumento",
        current: "Peso attuale",
        target: "Target",
        after: "Peso stimato",
        valueChange: "Importo prima / dopo",
        contribution: "Nuovo versamento",
        overweight: "Gia sopra il target",
        reducesGap: "Riduce lo scostamento",
        noAllocation: "Nessun versamento necessario",
        unallocated: "Importo non allocato",
        asOf: "Valori aggiornati al {date}",
        note:
          "Piano indicativo in valuta base. Non esegue acquisti e non considera quote intere, commissioni, spread o disponibilita presso il broker.",
      },
      apply: {
        eyebrow: "Aggiorna il portafoglio",
        title: "Trasforma il piano in una modifica reale",
        body:
          "Prima prepariamo la modifica verificando prezzi e quote intere. Potrai poi applicarla al portafoglio senza vendere posizioni e senza usare una modifica guidata.",
        prepare: "Prepara modifica",
        preparing: "Verifico la modifica...",
        confirm: "Applica il versamento",
        applying: "Applico il versamento...",
        manual: "Modifica manualmente",
      },
      errors: {
        invalidAmount: "Inserisci un importo maggiore di zero.",
        incomplete:
          "Non possiamo calcolare un piano affidabile perche manca il valore corrente di una o piu posizioni.",
        unavailable:
          "Il piano non e disponibile in questo momento. Riprova tra poco.",
        portfolioMissing: "Portafoglio non disponibile.",
        noChanges: "Il piano non richiede modifiche alle posizioni.",
        amountTooLow:
          "L'importo e troppo basso per applicare il piano con quote intere.",
        prepareFailed:
          "Non e stato possibile preparare la modifica. Riprova tra poco.",
        applyFailed:
          "Non e stato possibile applicare il versamento. Riprova tra poco.",
      },
    },
    portfolioAnalysis: {
      heroEyebrow: "Analisi approfondita",
      title: "Diagnosi portafoglio",
      subtitle:
        "Lettura compatta dei segnali che contano davvero: robustezza, punti fragili e sensibilita ai tassi.",
      heroNote: "Focus su rischio, tassi e mosse prioritarie.",
      heroKicker: "Lettura intelligente del rischio",
      currentFocus: "Focus attuale",
      refreshHint:
        "Rigenera i due motori analitici con i dati correnti del portafoglio.",
      savedLoadingTitle: "Carico la diagnosi salvata",
      savedLoadingBody:
        "Apro direttamente l'ultima diagnosi ancora disponibile.",
      cachedLabel: "Diagnosi salvata il",
      cachedTooltip: "Nuova diagnosi disponibile dal",
      confirm: {
        eyebrow: "Diagnosi portafoglio",
        title: "Generare una nuova diagnosi?",
        body:
          "La diagnosi utilizza una delle elaborazioni periodiche disponibili e restera consultabile per 30 giorni. Potrai generarne una nuova alla scadenza o dopo una modifica del portafoglio.",
        cancel: "Non ora",
        start: "Genera diagnosi",
      },
      ratePressureMap: "Tassi e sensibilita",
      expectedShortfall: "Expected shortfall",
      expectedShortfallHint: "Perdita media attesa negli scenari peggiori",
      equityCrash: "Crash azionario",
      equityCrashHint: "Impatto stimato sul portafoglio in uno shock equity",
      fxShock: "FX shock 5%",
      fxShockHint: "Impatto stimato di un movimento forte sul cambio",
      scoreSignal: "Segnale punteggio",
      stressSignal: "Segnale stress",
      pressureGuide:
        "Lettura visiva delle aree piu sensibili al ciclo dei tassi.",
      lowBand: "Basso",
      midBand: "Medio",
      highBand: "Alto",
      premiumLocked: "Analisi disponibile con Premium.",
      premiumExplain:
        "Questa pagina si sblocca insieme al ribilanciamento avanzato. La trovi qui quando il piano Premium e attivo.",
      backToProposal: "Torna alla proposta",
      backToProposalShort: "Torna alla proposta",
      refresh: "Aggiorna analisi",
      loadingTitle: "Stiamo generando l'analisi del portafoglio",
      loadingBody:
        "Sto combinando segnali qualitativi, analisi quantitativa e scenari sui tassi: puo richiedere qualche secondo in piu.",
      errorTitle: "Errore durante il caricamento dell'analisi",
      errors: {
        insightsFailed: "Non sono riuscito a caricare gli insight.",
        ratesFailed: "Non sono riuscito a caricare l'analisi tassi.",
        loadFailed: "Non sono riuscito a caricare l'analisi.",
      },
      overview: "Lettura complessiva",
      confidence: "Confidenza",
      executiveBrief: "Diagnosi in breve",
      scoreOverview: "Tenuta del portafoglio",
      supportingSignals: "Indicatori principali",
      portfolioSummary: "Punti di forza e aspetti da monitorare",
      portfolioStrengths: "Punti di forza",
      portfolioWatchpoints: "Aspetti da monitorare",
      decisionPulse: "In sintesi",
      detailsTab: "Dettagli",
      quantScore: "Tenuta quantitativa",
      qualScore: "Qualita della struttura",
      quantScoreHint:
        "Come reagisce il portafoglio a volatilita, concentrazione e movimenti valutari.",
      qualScoreHint:
        "Quanto la composizione e equilibrata e coerente nei diversi scenari.",
      quantScoreBadge: "Dati di portafoglio",
      qualScoreBadge: "Qualita costruttiva",
      quantSummary: "Sintesi quantitativa",
      qualSummary: "Sintesi qualitativa",
      primaryStrength: "Forza chiave",
      primaryRisk: "Rischio chiave",
      nextMove: "Priorita immediata",
      fullAssessment: "Valutazione generale",
      topActions: "Mosse prioritarie",
      riskFlags: "Punti da monitorare",
      scenarioFrame: "Scenari",
      rateSnapshot: "Quadro tassi",
      currentExposure: "Esposizione attuale",
      volatilitySignal: "Segnale volatilita",
      strategicAdvice: "Indicazione strategica",
      detailedView: "Dettagli dell'analisi",
      detailedViewHint:
        "Apri una sezione quando vuoi approfondire i dati che sostengono la diagnosi.",
      correlation: "Matrice di correlazione",
      drawdown: "Drawdown e rischio di coda",
      rateSensitivity: "Sensibilita ai tassi",
      concentration: "Concentrazione portafoglio",
      monteCarlo: "Simulazione Monte Carlo",
      beta: "Beta e sensibilita al mercato",
      blackSwan: "Stress estremi",
      currencyRisk: "Valuta e rischio cambio",
      ratesTitle: "Analisi tassi",
      ratesImpact: "Impatto per asset class",
      ratesWarnings: "Paesi da monitorare",
      ratesRecommendations: "Azioni consigliate sui tassi",
      fullRecommendations: "Raccomandazioni complete",
      fullDefensive: "Strategie difensive complete",
      finalConsiderations: "Considerazioni finali",
      technicalNotes: "Note tecniche",
      benchmarkDeviation: "Scostamento dal benchmark",
      mitigation: "Mitigazioni",
      riskFlag: "Segnale rischio",
      scoreWeak: "Fragile",
      scoreBalanced: "Bilanciato",
      scoreStrong: "Forte",
      currencyColumn: "Valuta",
      empty: "Nessun dato disponibile.",
      detailLabels: {
        summary: "Sintesi",
        region: "Area",
        country: "Paese",
        comment: "Lettura",
        warning: "Punto da monitorare",
        recommendations: "Indicazioni",
        country_specific_warnings: "Aree da monitorare",
        asset_class_impact: "Impatto per asset class",
        impact_level: "Livello di impatto",
        mitigation_tips: "Possibili azioni",
        benchmark_deviation: "Scostamento dal benchmark",
        risk_warning: "Segnale di rischio",
        key_strengths: "Punti di forza",
        key_weaknesses: "Punti da monitorare",
        limitations: "Limiti della lettura",
        notes: "Note",
      },
    },
    portfolioCreate: {
      topbar: {
        dashboard: "Dashboard",
      },
      phases: {
        profile: "Profilo investitore",
        portfolio: "Portafoglio",
      },
      stepperLabels: {
        "1": "Capacità",
        "2": "Esperienza",
        "3": "Tolleranza",
        "4": "Default",
        "5": "Conferma",
        "7": "Tipo",
        "8": "Scopo",
        "9": "Tempo",
        "10": "Rischio",
        "11": "Preferenze",
        "12": "Genera",
      },
      steps: {
        "1": {
          label: "Obiettivo",
          eyebrow: "Profilo · 1 di 6 - Obiettivo",
          title: "Obiettivo",
          sub: "Capire cosa ti serve dal portafoglio, non cosa comprare.",
        },
        "2": {
          label: "Orizzonte",
          eyebrow: "Profilo · 2 di 6 - Orizzonte temporale",
          title: "Orizzonte temporale",
          sub: "Quanto tempo puoi lasciare investito senza toccarlo.",
        },
        "3": {
          label: "Rischio",
          eyebrow: "Profilo · 3 di 6 - Rischio",
          title: "Rischio",
          sub: "Come reagisci a cali temporanei e quanto ti impattano davvero.",
        },
        "4": {
          label: "Piano",
          eyebrow: "Profilo · 4 di 6 - Piano finanziario",
          title: "Piano finanziario",
          sub: "Capacita finanziaria, liquidita e vincoli legati a date.",
        },
        "5": {
          label: "Extra",
          eyebrow: "Profilo · 5 di 6 - Extra",
          title: "Extra - esperienza e valuta",
          sub:
            "Serve solo per calibrare spiegazioni e dettagli. Puoi saltare questo step.",
        },
        "6": {
          label: "Riepilogo",
          eyebrow: "Profilo · 6 di 6 - Riepilogo",
          title: "Riepilogo profilo",
          sub:
            "Controlla le risposte. Confermando, il profilo viene salvato e il Portafoglio si sblocca.",
        },
        "7": {
          label: "Tipo",
          eyebrow: "Portafoglio · Come vuoi iniziare?",
          title: "Come vuoi costruire il portafoglio?",
          sub:
            "Scegli il punto di partenza. Puoi cambiare idea in qualsiasi momento.",
        },
        "8": {
          label: "Scopo",
          eyebrow: "Portafoglio · 1 di 5 - Scopo",
          title: "Scopo",
          sub: "Definisci a cosa serve questo portafoglio.",
        },
        "9": {
          label: "Tempo",
          eyebrow: "Portafoglio · 2 di 5 - Tempo e capitale",
          title: "Tempo e capitale",
          sub: "Orizzonte, valuta e capitale iniziale.",
        },
        "10": {
          label: "Rischio",
          eyebrow: "Portafoglio · 3 di 5 - Rischio",
          title: "Rischio portafoglio",
          sub: "Scegli quanto usare il profilo massimo già calcolato.",
        },
        "11": {
          label: "Preferenze",
          eyebrow: "Portafoglio · 4 di 5 - Preferenze",
          title: "Preferenze",
          sub: "Cambio, geografie, strumenti e allocation opzionale.",
        },
        "12": {
          label: "Genera",
          eyebrow: "Portafoglio · 5 di 5 - Revisione",
          title: "Revisione",
          sub: "Controlla e genera la proposta.",
        },
      },
      portfolioType: {
        newTitle: "Costruisci da zero",
        newDesc:
          "Partiamo dal tuo profilo e generiamo una proposta su misura con motivazioni e trade-off chiari.",
        newBadge: "Consigliato per iniziare",
        importTitle: "Importa portafoglio",
        importDesc:
          "Hai gia un portafoglio? Usiamo questa scelta come punto di partenza anche nel nuovo wizard.",
        importBadge: "Per chi ha gia investito",
      },
      nav: {
        initialHint: "Le risposte si salvano quando completi il profilo.",
        profilePhase: "Fase 1 di 2 · Profilo investitore",
        portfolioPhase: "Fase 2 di 2 · Portafoglio",
        back: "Indietro",
        startProfile: "Inizia il profilo",
        savingProfile: "Salvo profilo...",
        toPortfolio: "Avanti al portafoglio",
        toImport: "Vai all'import",
        generate: "Genera portafoglio",
        next: "Avanti",
      },
      errors: {
        saveProfile:
          "Non sono riuscito a salvare il profilo investitore. Riprova tra poco.",
        saveProfileNetwork:
          "Errore di rete durante il salvataggio del profilo. Riprova.",
        generatePortfolio:
          "Profilo salvato, ma non sono riuscito a generare la proposta.",
        generateAiUnavailable:
          "Servizio AI temporaneamente non disponibile. Riprova tra poco.",
        generateIncompleteMarketData:
          "La proposta non e stata salvata perche uno o piu strumenti non hanno dati prezzo, valuta o quantita completi. Riprova: sceglieremo una combinazione piu solida.",
        generateMarketDataUnavailable:
          "Il servizio dati di mercato è temporaneamente indisponibile. Nessun portafoglio è stato salvato. Puoi riprovare tra poco oppure tornare alle scelte.",
        generateAmountTooLow:
          "Importo troppo basso per costruire questa proposta con quote intere.",
        generateUniverseTooSmall:
          "Con questo capitale non troviamo abbastanza strumenti acquistabili per costruire una proposta solida. Aumenta l'importo o riprova con meno vincoli.",
        generateConstraintsUnavailable:
          "Con le scelte attuali non sono disponibili abbastanza strumenti compatibili per costruire un portafoglio che rispetti tutti i limiti. Nessun portafoglio è stato salvato. Puoi rivedere le scelte del portafoglio.",
        generateMissingSetup:
          "Inserisci una valuta base e un capitale iniziale di almeno 500 nella valuta base prima di creare il portafoglio.",
        generateAllEquityInvalid:
          "Non è stato possibile registrare la conferma del portafoglio 100% azionario. Torna alla scelta del rischio e confermala di nuovo.",
        portfolioLimitReached:
          "Hai già 2 portafogli salvati. Elimina un portafoglio prima di crearne un altro.",
        generateNetwork:
          "Errore di rete. Controlla la connessione e riprova.",
      },
      profileSaving: {
        title: "Salvo il profilo",
        subtitle:
          "Sto fissando obiettivi, rischio e vincoli prima di costruire il portafoglio.",
        steps: ["Profilo", "Rischio", "Pronto"],
      },
      generation: {
        errorTitle: "Qualcosa non ha girato bene",
        title: "Costruisco la proposta",
        errorSubtitle:
          "Il profilo resta modificabile. Puoi riprovare senza perdere le risposte.",
        reviewChoicesSubtitle:
          "Il profilo resta salvato e le risposte non andranno perse.",
        subtitle:
          "Il profilo e gia salvato. Ora genero il portafoglio nel flusso corretto.",
        retry: "Riprova",
        reviewChoices: "Rivedi le scelte",
        steps: [
          "Lettura del contesto macroeconomico",
          "Selezione dall'universo investibile (+250 asset)",
          "Calibrazione sul profilo di rischio",
          "Costruzione della proposta spiegata",
        ],
      },
    },
  },
  en: {
    onboardingChoice: {
      eyebrow: "Your next step",
      welcome: {
        title: "Your portfolio.",
        accent: "Your way.",
        description: "Let’s start with you and your goals. How would you like to answer?",
      },
      profile: {
        title: "Your profile.",
        accent: "Your way.",
        description: "Your goals, experience and approach to risk. Choose how to tell us.",
      },
      portfolio: {
        title: "Your profile is ready.",
        accent: "Let’s build.",
        description: "Let’s shape the portfolio you have in mind.",
      },
      manualDescription: "Let’s start with your goals, one question at a time.",
      journeyLabel: "Your journey",
      profileStep: "Your profile",
      portfolioStep: "Your portfolio",
      completed: "Completed",
      profileComplete: "Profile completed",
      avatar: {
        label: "With the avatar",
        title: "Let’s talk.",
        description: "The avatar asks the questions. You answer out loud, in your own words.",
        action: "Start with the avatar",
        note: "You choose when to turn on the microphone.",
        preview: "I’m listening. Let’s start with you.",
      },
      questionnaire: {
        label: "With the questionnaire",
        title: "One step at a time.",
        description: "Read each question and choose your answers. Take the time you need.",
        action: "Start the questionnaire",
        note: "Just a few clicks. No microphone needed.",
        previewLabel: "Your goals",
        previewQuestion: "What matters most to you?",
        previewAnswer: "Growing my capital",
      },
      preparing: "Getting ready…",
      resume: "Resume the questionnaire",
      continueAvatar: "Continue with the avatar",
      useQuestionnaire: "I prefer the questionnaire",
      reviewNote: "You can review every answer before confirming.",
      unavailable: "The avatar is unavailable right now. Try again or continue with the questionnaire.",
      reviewProfile: "Review your answers before confirming your profile.",
      reviewRiskDraft: "Answers collected with the avatar. Review and save your profile to apply them.",
      reviewPortfolioDraft: "Answers collected with the avatar. Review them before continuing or generating your portfolio.",
      abandoned: "You ended the avatar session. No answers were applied. You can start again or choose the questionnaire.",
      reviewAllEquity: "You requested an all-equity portfolio. Confirm this choice using the dedicated control below to continue.",
    },
    common: {
      languageNames: {
        it: "Italian",
        en: "English",
      },
      menu: "Menu",
      logout: "Logout",
    },
    language: {
      label: "Language",
      ariaLabel: "General language",
      saved: "Language updated.",
      saving: "Saving...",
    },
    pwaInstall: {
      eyebrow: "Install the app",
      title: "Add it to your phone Home screen.",
      browserPrompt: "The browser can open the install prompt.",
      iosManual: "On iPhone, installation stays manual from Safari.",
      chromeMenu: "If Chrome does not open the popup, use the browser menu.",
      needsEnvironment:
        "HTTPS and service worker support are required to install it.",
      closeLabel: "Close install suggestion",
      install: "Install app",
      later: "In 24h",
      hideForever: "Do not show again",
      reminder: "Reminder every 24h",
      iosHintPrefix: "On iPhone: open",
      share: "Share",
      addHome: "Add to Home Screen",
      iosHintMiddle: "and choose",
      androidHintPrefix: "On Android: open the menu",
      androidInlinePrefix:
        "On Android: if Chrome does not show the popup immediately, open the menu",
      androidHintMiddle: "and choose",
      androidHintOr: "or",
      addHomeScreen: "Add to Home screen",
      pwaCheck: "PWA check:",
      serviceWorker: "Service Worker",
      ok: "ok",
      no: "no",
      androidHttps:
        "On Android, installation requires https://www.unmatt.com.",
    },
    nav: {
      eyebrow: "Navigation",
      allSections: "All sections",
      mobileSubtitle: "Full mobile navigation",
      openMenu: "Open menu",
      closeMenu: "Close menu",
      lockedPortfolioTitle: "Unlocked after the investor profile",
      tagline: "Understand, build, decide.",
      items: {
        dashboard: "Dashboard",
        investor: "Investor profile",
        portfolio: "Portfolio",
        academy: "Academy",
        expert: "Expert",
        macro: "Scenario",
        ideas: "Ideas",
        brokers: "Brokers",
        account: "Account",
      },
      pageHeaders: {
        dashboard: {
          title: "Dashboard",
          subtitle: "A clear view of your next steps and useful content.",
        },
        investor: {
          title: "Investor profile",
          subtitle: "Goals, time horizon and risk attitude in one guided path.",
        },
        portfolio: {
          title: "Portfolio",
          subtitle: "Build, import and analyse in the same workspace.",
        },
        academy: {
          title: "Academy",
          subtitle: "Lessons, quizzes and badges inside the same internal navigation.",
        },
        expert: {
          title: "Expert",
          subtitle: "Human review requests and reports for your case.",
        },
        macro: {
          title: "Scenario",
          subtitle:
            "News, rates and macro signals to understand what is moving markets.",
        },
        ideas: {
          title: "Ideas",
          subtitle: "Weekly signals to observe, with sources and measurable follow-up.",
        },
        brokers: {
          title: "Broker costs",
          subtitle: "Compare costs and features without leaving the flow.",
        },
        account: {
          title: "Account",
          subtitle: "Profile, preferences and security in the same frame.",
        },
      },
    },
    accountMenu: {
      title: "Personal area",
      subtitle: "Profile, security and support",
      profile: "Profile",
      security: "Security and password",
      support: "Support",
      account: "Account",
    },
    accountPreferences: {
      title: "Language preferences",
      intro:
        "Choose the general Unmatt language: interface, portfolio proposal and generated text.",
      contentEyebrow: "General language",
      contentBody:
        "The same choice is used for both the site and AI-generated explanations.",
      save: "Save preferences",
      saving: "Saving...",
      saved: "Language preferences saved.",
      saveError: "Unable to save preferences.",
      networkError: "Network error. Try again.",
    },
    accountPage: {
      eyebrow: "Account",
      title: "User profile",
      intro:
        "Your account details, current level and plan options in one place.",
      loadError: "Unable to load account.",
      missingUser: "User not found.",
      fields: {
        email: "Email",
        plan: "Plan",
        planPremium: "Premium",
        planFree: "Free",
        createdAt: "Created",
        lastLoginAt: "Last login",
        lastProvider: "Last login provider",
        lastProviderAccountId: "Provider account id",
      },
      knowledge: {
        eyebrow: "Financial knowledge badge",
        level: "Level",
      },
      premium: {
        title: "Upgrade to Premium",
        intro:
          "More portfolios, advanced analysis and tools to support your strategies.",
        monthlyTitle: "Monthly Premium",
        monthlySubtitle: "Charged every month",
        yearlyTitle: "Yearly Premium",
        yearlySubtitle: "Billed once a year",
        cta: "Request Premium",
        activeCta: "Already active",
        alreadyPremium: "Your account is already Premium.",
        pendingPayment:
          "Prices shown are indicative; commercial activation will be available soon.",
      },
    },
    accountSecurity: {
      eyebrow: "Security and password",
      title: "Protect access to your account",
      intro:
        "This area will let you update your password, check the current login method and manage security controls. The structure is ready; the real backend connection will come next.",
      passwordEyebrow: "Password change",
      passwordTitle: "Area ready, activation in the next step",
      passwordBody:
        "The flow will be connected here. For now, the section already shows how it will be organised, so the path stays clear.",
      currentPassword: "Current password",
      currentPasswordPlaceholder: "Enter your current password",
      newPassword: "New password",
      newPasswordPlaceholder: "Choose a new password",
      confirmPassword: "Confirm new password",
      confirmPasswordPlaceholder: "Repeat the new password",
      updatePassword: "Update password",
      backendPending: "Backend connection coming",
      panels: {
        accessMethod: {
          title: "Login method",
          body:
            "Here we will show the provider you currently use and, if needed, the path to update your password or switch to a different login method.",
        },
        tips: {
          title: "Security tips",
          body:
            "Use a unique, long password that you do not share. If you have doubts about account access, change it as soon as the flow is active.",
        },
        support: {
          title: "Support",
          body:
            "If you lost access or have an urgent doubt, you can use the Support page and contact us directly for now.",
        },
      },
    },
    supportPage: {
      title: "Need help?",
      intro:
        "If you have doubts about your account, investor profile, portfolio or how to use the platform, you can email us directly.",
      emailEyebrow: "Contact email",
      emailBody:
        "We will reply as soon as possible. When you write, try to mention where you got stuck or what you want to clarify.",
      whatsappEyebrow: "Support WhatsApp",
      whatsappCta: "Write on WhatsApp",
      whatsappBody:
        "If you prefer a more direct contact, you can also write to us on WhatsApp.",
      feedback: {
        eyebrow: "Help us improve",
        title: "Report a bug or suggest a feature",
        body:
          "Unmatt is a young, continuously evolving project. Bug reports and feature requests help us understand what to improve, and every message is read by the team.",
        typeLabel: "Request type",
        typeBug: "Bug report",
        typeFeature: "Feature request",
        typeOther: "Other",
        subjectLabel: "Subject",
        subjectPlaceholder: "Describe the point in a few words",
        messageLabel: "Details",
        messagePlaceholder:
          "Tell us what happened or what you would like to be able to do...",
        send: "Send to Unmatt",
        sending: "Sending...",
        success: "Thank you. Your message reached the Unmatt team.",
        error:
          "We could not send your message. Try again or use the email address above.",
      },
    },
    offlinePage: {
      badge: "Offline",
      title: "No connection available",
      body:
        "The app and some static resources remain available, but this page needs network access to load the latest data. Try again when the connection is back.",
      home: "Back home",
      retry: "Try again",
    },
    verifyEmail: {
      title: "Verify email",
      fallbackBody: "Verification in progress...",
      fallbackBox: "One moment...",
      body: "We are confirming your email address.",
      loading: "Verification in progress...",
      invalidLink: "Invalid link.",
      invalidToken: "Invalid or expired token.",
      success: "Email verified! You can now sign in.",
      networkError: "Network error. Try again.",
      login: "Go to login",
      retry: "Try again",
      consumed:
        "If you opened the link more than once, it may have already been used.",
    },
    resetPassword: {
      title: "Reset password",
      fallbackBody: "Preparing password reset...",
      fallbackBox: "One moment...",
      body: "Choose a new password to regain access to your account.",
      invalidLink: "Invalid link.",
      newPassword: "New password",
      confirmPassword: "Confirm password",
      passwordPlaceholder: "At least 8 characters",
      submit: "Update password",
      submitting: "Updating...",
      showPassword: "Show password",
      hidePassword: "Hide password",
      success: "Password updated. You can now sign in.",
      login: "Go to login",
      retry: "Try again",
      errors: {
        password: "Password must be at least 8 characters.",
        mismatch: "Passwords do not match.",
        network: "Network error. Try again.",
        failed: "Unable to update the password.",
      },
      consumed:
        "The link is valid for one use only. If it expired, request a new one from sign in.",
    },
    devEmailPreview: {
      eyebrow: "Email preview",
      description: "Local preview route for the email confirmation template.",
      iframeTitle: "Email confirmation preview",
    },
    landing: {
      navLinks: [
        { href: "#come-funziona", label: "How it works" },
        { href: "#funzionalita", label: "Features" },
        { href: "/editoriale", label: "Journal" },
        { href: "#faq", label: "FAQ" },
      ],
      nav: {
        login: "Sign in",
        start: "Start now",
      },
      publicHeader: {
        tagline:
          "Unmatt helps you understand, build a proposal and decide more calmly.",
        discover: "Discover features",
        features: "Features",
        transparency: "Transparency",
        teams: "For teams",
        faq: "FAQ",
        start: "Start now",
      },
      hero: {
        eyebrow: "Guided learning + explained proposal",
        titleLine1: "Understand calmly,",
        titleAccent: "choose better.",
        copy:
          "Academy, investor profile, updated macro context and over 250 selected assets: Unmatt takes you from the first questions to a clear proposal. The final decision always stays yours.",
        loginTitle: "Welcome back",
        loginCopy: "Sign in to build, review and decide more calmly.",
      },
      heroSteps: ["Learn", "Build", "Decide"],
      heroStats: [
        { value: "250+", label: "Selected assets", tone: "green" },
        { value: "100%", label: "Transparency", tone: "text" },
        { value: "0", label: "Automatic decisions", tone: "blue" },
      ],
      universe: {
        title: "One universe.",
        titleAccent: "Many possibilities.",
        copy:
          "Every point represents an available instrument. Explore the areas Unmatt organises and compares before building a proposal.",
        activeAssets: "selected instruments",
        activeAssetsDescription:
          "From capital protection to more dynamic growth opportunities.",
        loading: "Loading the universe…",
        unavailable: "The universe is currently unavailable.",
        retry: "Try again",
        detailLabel: "Selected area",
        detailClose: "Close details",
        cta: "Build your proposal",
        classLabels: {
          equity: "Equity",
          bonds: "Bonds",
          cash: "Money market",
          commodities: "Commodities",
          crypto: "Crypto",
          alternatives: "Alternatives",
        },
        classDescriptions: {
          equity:
            "Instruments designed for growth and participation in equity markets.",
          bonds:
            "Bond solutions with distinct roles across stability, income and duration.",
          cash:
            "Invested money-market instruments for short-term needs and stability.",
          commodities:
            "Commodity exposures used to diversify scenarios and sources of risk.",
          crypto:
            "High-volatility satellite exposures considered only in compatible contexts.",
          alternatives:
            "Instruments with cross-cutting characteristics or complementary construction roles.",
        },
      },
      portfolioShowcase: {
        eyebrow: "Real examples, identities protected",
        title: "Different portfolios. Different choices.",
        copy:
          "A rotating selection of portfolios genuinely built with Unmatt, chosen to show distinct approaches and compositions.",
        privacy:
          "Allocations are rounded and fully anonymised. We never show capital, instruments, dates or personal data.",
        exampleLabel: "Example",
        styleLabels: {
          defensive: "Defensive",
          balanced: "Balanced",
          balanced_growth: "Balanced growth",
          growth: "Growth-oriented",
        },
        objectiveLabels: {
          capital_preservation: "Capital preservation",
          moderate_growth: "Balanced growth",
          long_term_growth: "Equity-oriented growth",
          income: "Periodic income",
          liquidity_parking: "Temporary capital",
          mixed_or_unsure: "Balanced objectives",
        },
        horizonLabels: {
          lt_12m: "Less than 1 year",
          "1_3y": "1–3 years",
          "3_7y": "3–7 years",
          gt_7y: "More than 7 years",
        },
        allocationLabels: {
          equities: "Equity",
          bonds: "Bonds",
          cash: "Money market",
          commodities: "Commodities",
          crypto: "Crypto",
        },
      },
      trustItems: [
        { emoji: "🔒", title: "Privacy & control", text: "you stay in charge" },
        { emoji: "📊", title: "Updated context", text: "current macro view" },
        {
          emoji: "✅",
          title: "No automatic decisions",
          text: "always your choice",
        },
        { emoji: "📚", title: "Integrated Academy", text: "learn before acting" },
      ],
      how: {
        label: "How it works",
        title: "A clear path,",
        titleAccent: "really for everyone.",
        copy:
          "You do not need to know everything already. You just need to understand the next step clearly.",
      },
      howSteps: [
        {
          icon: "graduation",
          title: "Learn with Academy",
          desc:
            "Short lessons on risk, markets, ETFs and strategies. They prepare you without taking anything for granted.",
        },
        {
          icon: "clipboard",
          title: "Define your profile",
          desc:
            "Time horizon, goals and risk tolerance become the foundation of the proposal.",
        },
        {
          icon: "compass",
          title: "Build the proposal",
          desc:
            "The system reads the context and works inside an organised investable universe.",
        },
        {
          icon: "target",
          title: "You decide",
          desc:
            "Every choice is explained. You decide only if the proposal truly convinces you.",
        },
      ],
      features: {
        label: "Features",
        title: "Everything you need to invest with awareness.",
        text:
          "Learning, analysis and proposal live in one flow, without skipping the important steps.",
      },
      featureCards: [
        {
          icon: "graduation",
          title: "Academy",
          desc:
            "Learning modules on investing, risk, markets and strategies, with progress and badges.",
          points: ["Short lessons", "Concrete examples", "Progressive path"],
          tone: "purple",
        },
        {
          icon: "chart",
          title: "Profile + proposal",
          desc:
            "Your answers become a coherent proposal with motivations, risks and alternatives.",
          points: ["250+ selected assets", "Clear trade-offs", "Aware decision"],
          tone: "blue",
        },
        {
          icon: "globe",
          title: "Macro context",
          desc:
            "Rates, inflation and market scenario are translated into simple signals.",
          points: ["Updated over time", "Readable signals", "Connected to the proposal"],
          tone: "green",
        },
      ],
      observatory: {
        label: "Unmatt Observatory",
        title: "Understand what is happening,",
        titleAccent: "before deciding.",
        copy:
          "Macro scenarios, essential guides and our editorial method live in one public space. Separate signals from noise before connecting them to your portfolio.",
        scenarioEyebrow: "Current scenario",
        scenarioFallbackTitle: "An ordered reading of the markets",
        scenarioFallbackBody:
          "Growth, inflation, rates and liquidity translated into a readable map, with risks and conditions to monitor.",
        scenarioCta: "Read the Scenario",
        guideEyebrow: "Essential guide",
        guideTitle: "Diversification is not about owning many lines",
        guideBody:
          "Learn to recognise hidden concentrations and the actual sources of risk.",
        guideCta: "Open the guide",
        methodEyebrow: "Our method",
        methodTitle: "Data, assumptions and limits stay separate",
        methodBody:
          "We show sources, state uncertainty and distinguish general context from personal assessment.",
        methodCta: "Discover the method",
        allCta: "Enter the Observatory",
      },
      why: {
        label: "Why Unmatt",
        title: "Do not leave money",
        titleAccent: "under the mattress.",
        visualTitle: "Purchasing power over time · 2.5% inflation y/y",
        note: "10-year projection. For illustrative purposes only.",
      },
      bars: [
        { height: "90px", opacity: 0.85, tone: "green", label: "Portfolio" },
        { height: "63px", opacity: 0.7, tone: "blue", label: "Cash" },
        { height: "44px", opacity: 0.7, tone: "amber", label: "Bank account" },
        { height: "28px", opacity: 0.7, tone: "rose", label: "Idle" },
      ],
      metrics: [
        { value: "+47%", label: "Diversified portfolio", tone: "green" },
        { value: "-22%", label: "Purchasing power if idle", tone: "rose" },
        { value: "2.5%", label: "Average EU inflation", tone: "text" },
      ],
      reasons: [
        {
          emoji: "🔍",
          title: "Full transparency",
          desc:
            "Every proposal comes with explanations of why each asset was chosen, what risks it carries and what alternatives exist.",
        },
        {
          emoji: "🛡️",
          title: "Honesty about risks",
          desc:
            "Risks are always visible, limits are clear and there are no unrealistic promises. Unmatt also tells you when it is not time to move.",
        },
        {
          emoji: "🎯",
          title: "The decision is yours",
          desc:
            "Unmatt supports you without pushing. You can change constraints, compare scenarios and reach the proposal only when you feel ready.",
        },
      ],
      faq: {
        label: "FAQ",
        title: "Frequent questions.",
      },
      faqs: [
        {
          q: "Does Unmatt decide for me?",
          a:
            "No. Unmatt helps you understand and builds a proposal, but it does not make decisions for you and never executes anything automatically.",
        },
        {
          q: "Where does the portfolio proposal come from?",
          a:
            "It starts from goals, horizon, risk and constraints. Then it combines macro context and investable universe to build a coherent, explained proposal.",
        },
        {
          q: "Do I need to know finance already?",
          a:
            "No. Academy and concrete examples guide you step by step, even if you start from zero.",
        },
        {
          q: "Can I change the path?",
          a: "Yes. You can update preferences, constraints and profile whenever you want.",
        },
      ],
      cta: {
        title: "Start your path today.",
        copy:
          "Begin with Academy, build your profile and reach the proposal when you feel ready.",
        login: "Sign in",
        createAccount: "Create account",
      },
      footerLinks: [
        { href: "/editoriale/approfondimenti", label: "Insights" },
        { href: "/editoriale/scenari", label: "Scenario" },
        { href: "/editoriale/guide", label: "Guides" },
        { href: "/editoriale/metodo", label: "Method" },
        { href: "/editoriale/privacy", label: "Privacy" },
        { href: "/editoriale/disclaimer", label: "Disclaimer" },
        { href: "#faq", label: "FAQ" },
      ],
      footerRights: "2026 Unmatt. All rights reserved.",
    },
    loginCard: {
      signinTitle: "Welcome back!",
      signupTitle: "Create account",
      signinSubtitle: "Sign in to manage your intelligent portfolio.",
      signupSubtitle:
        "Create an account with email and password. We will send an email verification.",
      createAccount: "Create account",
      signIn: "Sign in",
      emailLabel: "EMAIL",
      emailPlaceholder: "you@example.com",
      passwordLabel: "PASSWORD",
      forgotPassword: "Forgot?",
      hidePassword: "Hide password",
      showPassword: "Show password",
      wait: "Please wait...",
      enterDashboard: "Enter Dashboard ->",
      createAccountCta: "Create account ->",
      divider: "or continue with",
      noAccount: "No account yet? ",
      alreadyAccount: "Already have an account? Sign in",
      disclaimer:
        "Unmatt supports you without pushing. The proposal should be read and evaluated only if you recognize it as coherent with your goals.",
      errors: {
        email: "Enter a valid email.",
        password: "Password must be at least 8 characters.",
        registration: "Registration failed.",
        credentials: "Email or password is not correct.",
        network: "Network error. Try again.",
        forgotEmail: "Enter your email first.",
      },
      messages: {
        accountCreated:
          "Account created! We sent you a verification email: open it and activate the account.",
        resetSent:
          "If the email exists, we sent you a link to reset your password.",
      },
    },
    dashboard: {
      greeting: {
        prefix: "Good morning",
        updatedToday: "Updated today",
      },
      actions: {
        newProposal: "New Proposal",
        edit: "Edit",
        open: "Open",
        go: "Go",
      },
      support: {
        title: "Expert",
        body:
          "Send a question about your portfolio to an expert affiliated with Unmatt. With Premium, you can also request a phone call every 6 months.",
        cta: "Talk to an expert",
      },
      guided: {
        eyebrow: "Guided path",
        title: "Profile and portfolio stay at the center of the flow.",
        body:
          "The main path has two steps: first you define your investor profile, then you build or update the portfolio. Academy remains useful, but separate from the operating flow.",
        flowProfile: "Profile",
        flowPortfolio: "Portfolio",
        firstStep: "First step",
        secondStep: "Second step",
        secondStepWaiting: "Second step (waiting)",
        profileTitle: "Investor profile",
        profileDescription:
          "Define goals, time horizon and risk attitude. This step gives context to the proposal and makes everything else readable.",
        portfolioTitle: "Portfolio",
        portfolioDescription:
          "Choose structure and preferences to get a clear, readable proposal.",
        review: "Review path",
        start: "Start",
        completeInvestorFirst: "Complete investor first",
        viewProposal: "View proposal",
        profileHint: "~ 2 minutes",
        portfolioHint: "~ 3 minutes",
        lockedHint: "Unlocked after the profile",
        profileCompletedMissing:
          "Profile completed, but the risk summary is not available yet.",
        profileLockedInfo:
          "Complete this step to unlock portfolio construction on a more coherent base.",
        portfolioCompletedMissing:
          "Portfolio completed, but the proposal summary is not available yet.",
      },
      legacy: {
        step: "Step",
        performance: {
          eyebrow: "Capital at work",
          title: "How your portfolio is doing",
          bodyActive:
            "Here you see how much you invested, what the portfolio is worth today and the difference accumulated so far. To read the trend over time or individual instruments, use the Performance tab.",
          bodyEmpty:
            "Once you create your portfolio, the key performance numbers will appear here. The full detail will be available in the portfolio Performance tab.",
          quickTitle: "Quick read",
          quickBody:
            "The comparison is between invested capital and current portfolio value. Return shows the variation accumulated so far, not a future forecast.",
          pnl: "Current gain / loss",
          holdingsRead: "Instruments read",
          coverage: "Coverage",
          coverageUnavailable: "Coverage unavailable",
          deepDiveTitle: "Want to understand how you got here?",
          deepDiveBody:
            "Open the Performance tab to see trend over time, historical growth and single-instrument detail.",
          deepDiveCta: "Explore performance",
          emptyTitle:
            "You will see the quick capital summary here once the portfolio is ready",
          emptyBody:
            "When you create your portfolio, invested capital, current value and return will appear here. The full detail will be in the portfolio Performance tab.",
        },
        overviewHero: {
          headline: "Everything that matters, in a clearer path.",
          body:
            "Start from the investor profile, build a proposal coherent with your goals and follow the portfolio over time. Less noise, more context to understand what you are doing.",
          reviewProfile: "Review profile",
          completeProfile: "Complete profile",
          openAcademy: "Open Academy",
          goPortfolio: "Go to portfolio",
          performanceActive: "Performance available in the portfolio",
          performanceReady: "Performance ready once the portfolio is completed",
        },
        statusOverview: {
          riskTitle: "Risk profile",
          riskLocked:
            "Complete the profile to see your risk-level summary here.",
          riskMissing: "The risk summary is not available yet.",
        },
        riskProfileSummary: {
          title: "Risk profile",
          score: "Current score",
          activeBand: "Active band",
          position: "Position",
          scoreAria: "Risk score",
          scoreOutOf: "out of 100",
          buckets: {
            conservative: "Conservative",
            moderate: "Moderate",
            balanced: "Balanced",
            dynamic: "Dynamic",
            aggressive: "Aggressive",
          },
        },
        academyTrack: {
          eyebrow: "Self-paced path",
          title: "Academy and knowledge badge",
          body:
            "A dedicated space to better understand investments, learn calmly and grow your badge.",
          available: "Always available",
          finalBody:
            "You can use it at any time, before or after the proposal, to explore concepts more clearly.",
          cta: "Go to Academy",
          knowledgeBadge: "Academy level",
          level: "Level",
        },
        portfolioSummary: {
          fallback: "Proposal saved. Open it to see the details.",
          updatedPrefix: "Updated",
          saved: "Saved",
        },
      },
      overview: {
        badge: "Control room",
        profileTitle: "Investor profile",
        portfolioTitle: "Portfolio",
        knowledgeTitle: "Knowledge badge",
        statusTitle: "Current status",
        statusHeadline: "Everything under control",
      },
      introFacts: {
        keyNumbers: {
          title: "Key numbers",
          note: "Invested capital, current value and return at a glance.",
        },
        coverage: {
          title: "Coverage",
          note: "To see how much of the portfolio is read correctly.",
        },
        performanceTab: {
          title: "Performance tab",
          note:
            "To enter performance, growth and instruments only when needed.",
        },
      },
      profile: {
        title: "Investor Profile",
        updatedAt: "Updated on",
        updated: "Profile updated",
        missing:
          "Complete the investor profile to see your risk positioning here.",
        labels: {
          incomeStability: "Income stability",
          emergencyReserve: "Emergency reserve",
          maxTemporaryLoss: "Maximum loss",
          riskTolerance: "Vol. tolerance",
        },
        answers: {
          incomeStability: {
            stable: "Stable",
            mostly_stable: "Mostly stable",
            variable: "Variable",
            unstable: "Unstable or uncertain",
          },
          emergencyReserve: {
            over_12_months: "Over 12 months",
            six_to_twelve_months: "6-12 months",
            three_to_six_months: "3-6 months",
            under_three_months: "Under 3 months",
            none: "None",
          },
          maxTemporaryLoss: {
            loss_5: "-5%",
            loss_10: "-10%",
            loss_20: "-20%",
            loss_30: "-30%",
            loss_40: "-40%",
          },
          volatilityComfort: {
            very_low: "Very low",
            low: "Low",
            medium: "Medium",
            high: "High",
          },
        },
        riskProfiles: {
          conservative: "Conservative",
          moderate: "Moderate",
          balanced: "Balanced",
          dynamic: "Dynamic",
          aggressive: "Aggressive",
          unavailable: "Profile unavailable",
        },
      },
      academy: {
        title: "Academy",
        subtitle: "Your learning path",
        inProgress: "In progress",
        audiosCompleted: "audio completed",
        forYou: "For you:",
      },
      macroContext: {
        eyebrow: "Macro context",
        readyTitle: "Macro scenario updated",
        bannerTitle: "Macro report updated",
        bannerBody:
          "Rates, inflation and market scenarios translated into simple signals for your decisions.",
        emptyTitle: "Scenario updating",
        emptyBody:
          "As soon as the macro read is available, this card will show the summary used to contextualize portfolios and analysis.",
        generated: "Generated",
        ready: "Ready",
        pending: "Incoming",
        updated: "Updated",
        autoRefresh: "It updates automatically once the report is available.",
        openDetail: "Open report",
        signalReady: "Read",
        signalPending: "Waiting",
        signals: ["Rates", "Inflation", "FX"],
      },
      news: {
        eyebrow: "News to follow",
        title: "Market news",
        body:
          "A monthly selection of relevant economic news, translated and summarized to help you understand its impact.",
        relevance: "Why it matters",
        openArticle: "Read source",
        openAll: "View all",
        updated: "Updated",
      },
      portfolioCard: {
        emptyTitle: "You do not have a portfolio yet",
        emptyBody:
          "Create a new portfolio or import one you already own.",
        emptyCta: "Create or import portfolio",
      },
      portfolioPanel: {
        title: "My Portfolio",
        subtitle: "Live performance · updated today",
        saved: "Saved",
        viewProposal: "View proposal",
        meta: {
          base: "Base",
          updated: "Updated",
          created: "Created",
        },
        metrics: {
          invested: "Invested capital",
          currentValue: "Current value",
          return: "Return",
          initialCapital: "Initial capital",
          simulatedValue: "Simulated value",
          simulatedReturn: "Simulated return",
        },
        trend: {
          title: "Trend",
          realRange: "Real performance in the selected range",
          simulatedRange: "Simulated performance in the selected range",
          infoTitle:
            "The top value shows the current total return; below you see the variation for the selected period.",
          infoAria:
            "Info about the difference between total return and selected-period performance",
          realMode: "Since creation",
          simulationMode: "Historical simulation",
          loading: "Loading portfolio trend...",
          emptyTitle: "Trend not available yet",
          simulationEmptyTitle:
            "Historical data is unavailable for this portfolio for the selected period.",
          emptyBody:
            "The real chart starts from the first usable market close after portfolio creation. If the portfolio was just created or markets are closed, try historical simulation or check again after the next trading day.",
          fxNote:
            "Note: historical data uses local instrument prices; historical FX conversion is not included.",
          simulationNote:
            "Simulation based on the historical performance of the current allocation. Past returns do not guarantee future results.",
          creationEstimateNote:
            "The calculation uses the current portfolio composition and available historical prices. It is not an accounting record of executed transactions.",
          chartAria: "Portfolio trend",
        },
        periodic: {
          title: "Contributions over time",
          subtitle:
            "Scenario based on the periodic contributions set in the profile.",
          planLabel: "Plan",
          contributions: "Contributions",
          paidCapital: "Capital paid in",
          simulatedValue: "Value with contributions",
          simulatedReturn: "Contribution return",
          valueLine: "Simulated value",
          capitalLine: "Capital paid in",
          noContributions:
            "No periodic contribution falls inside the selected range.",
          loading: "Loading contribution scenario...",
        },
        allocation: {
          equities: "Equities",
          bonds: "Bonds",
          commodities: "Commodities",
          crypto: "Crypto",
          cash: "Money market",
        },
        table: {
          title: "Detailed composition",
          showAll: "Show all",
          instrument: "Name",
          composition: "Composition",
          need: "Need",
          weight: "Weight",
          value: "Value",
          investedAmount: "Initial amount",
          currentValue: "Current amount",
          gain: "Estimated change",
          return: "Return excluding FX",
          performanceNote:
            "Position amounts include currency conversion and residual cash. Period changes and returns are fixed-weight estimates excluding FX effects.",
          openSheet: "Open sheet",
          empty: "No instrument detail available.",
          loading: "Loading instrument details...",
        },
        proposal: "Proposal",
        fallbackSummary:
          "Portfolio built coherently with profile, horizon and target structure.",
        updatedAt: "Updated",
        topHoldings: "Top holdings",
      },
      statuses: {
        not_started: "Not started",
        in_progress: "In progress",
        completed: "Completed",
      },
    },
    academyPage: {
      headerTitle: "Academy",
      headerSubtitle: "Learn to invest, one module at a time.",
      modulePrefix: "Module",
      overviewGreeting: "Hi",
      overviewProgress: {
        beforeModules: "You completed",
        modules: "modules",
        betweenModulesAndAudios: "out of",
        and: "and",
        audios: "audio",
        continue: "Keep going!",
      },
      stats: {
        modules: "Modules",
        chapters: "Chapters",
        audios: "Audio",
      },
      gamification: {
        levelEyebrow: "Academy level",
        nextLevel: "{xp} XP left to become {level}",
        maxLevel: "You reached the highest level",
        missionEyebrow: "Weekly mission",
        continueModule: "Continue with “{module}”",
        missionBody:
          "Complete the next step in your path and move your level forward.",
        missionCompleted: "Learning path completed",
        missionCompletedBody:
          "You unlocked every Academy competence.",
        missionCta: "Continue the mission",
        levelUp: {
          eyebrow: "New level",
          body:
            "Your learning path is getting stronger. Keep going.",
          cta: "Continue",
        },
        badges: {
          eyebrow: "Competences",
          title: "The badges you earned",
          body:
            "Each badge represents a module completed in your learning path.",
          unlocked: "Unlocked",
          locked: "Locked",
          items: [
            {
              label: "Solid foundations",
              description: "Personal finance principles",
            },
            {
              label: "Banking choices",
              description: "Accounts, cards and intermediaries",
            },
            {
              label: "Numbers under control",
              description: "Returns and compound interest",
            },
            {
              label: "Protected capital",
              description: "Liquidity, emergencies and bonds",
            },
            {
              label: "Long-term strategy",
              description: "Stocks, ETFs and asset allocation",
            },
          ],
        },
      },
      modulesTitle: "Your modules",
      meta: {
        chapters: "chapters",
        audios: "audio",
        completed: "completed",
        chaptersCompleted: "chapters completed",
      },
      backToModules: "Back to modules",
      chapter: "Chapter",
      audio: "Audio",
      quiz: "quiz",
      statusNotStarted: "Not started",
      statusInProgress: "In progress",
      statusCompleted: "Completed",
      playAria: "Listen",
      completeAudioAria: "Mark audio completed",
      quizStart: {
        title: "Quiz",
        questions: "questions",
        open: "Open quiz",
      },
      quizInline: {
        completedTitle: "Quiz completed",
        correctAnswers: "correct answers",
        completedBody:
          "You completed this quiz with {pct}%. The result is saved in your learning path.",
        saving: "Saving your result...",
        saved: "Result saved.",
        saveError: "I could not save the result.",
        retrySave: "Retry saving",
        retry: "Retake quiz",
        close: "Close",
        chapterQuiz: "Chapter quiz",
        question: "Question",
        of: "of",
        closeQuiz: "Close quiz",
        correct: "Correct.",
        review: "Review this.",
        score: "Score",
        confirm: "Confirm",
        result: "See result",
        next: "Next",
        conceptQuestion: "Which concept belongs to the chapter \"{title}\"?",
        distractors: [
          "Checking the portfolio every day to react immediately",
          "Concentrating everything in a single instrument",
          "Ignoring costs, horizon and liquidity",
          "Changing strategy every time the market falls",
        ],
      },
      completion: {
        eyebrow: "Academy completed",
        title: "You completed the learning path",
        body:
          "You completed every module and reached the Academy’s highest knowledge level.",
        rewardTitle: "Final session available",
        rewardBody:
          "You can now request a call with an expert affiliated with Unmatt to apply what you learned to your portfolio.",
        primaryCta: "Request the session",
        secondaryCta: "Review the Academy",
        close: "Close",
        expertQuestion:
          "I completed the Academy and would like a final session about my portfolio.",
      },
    },
    investorPage: {
      eyebrow: "Investor path",
      title: "Investor profile",
      introBefore: "This phase helps us understand",
      introStrong: "who you are",
      introAfter:
        "as an investor: goals, time horizon and relationship with risk. Here we bring order, before building the proposal.",
      optional: "Optional",
      optionalShort: "opt",
      oneStep: "1 step per screen",
      actions: {
        editAnswers: "Edit answers",
        back: "Back",
        next: "Next",
        calculate: "Calculate profile",
        recalculate: "Recalculate profile",
      },
      steps: {
        objective: {
          title: "Objective",
          desc: "Understand what you need from the portfolio, not what to buy.",
        },
        horizon: {
          title: "Horizon",
          desc: "How long you can leave the money invested without touching it.",
        },
        risk: {
          title: "Risk",
          desc: "How you react to temporary drops and how much they really affect you.",
        },
        plan: {
          title: "Plan",
          desc: "Financial capacity, liquidity needs and date-related constraints.",
        },
        extras: {
          title: "Extra",
          desc: "Experience and reference currency, optional.",
        },
        review: {
          title: "Review",
          desc: "Read everything calmly, confirm and move to the portfolio.",
        },
      },
      objective: {
        options: {
          growth: {
            title: "Growth",
            description:
              "You aim to increase capital over time, accepting fluctuations.",
          },
          income: {
            title: "Income",
            description:
              "You prefer more regular flows, even with more moderate growth.",
          },
          protection: {
            title: "Protection",
            description:
              "Priority goes to stability: you want to limit drops and protect capital.",
          },
          mix: {
            title: "Mix",
            description: "You want a compromise: growth + stability, without extremes.",
          },
        },
        incomeQuestion:
          "Do you need the portfolio to generate regular short-term income?",
        incomeHintBefore: "This helps us understand whether you want",
        incomeHintStrong: "cashflow",
        incomeHintAfter: "or whether you prefer to reinvest everything.",
        incomeOptions: {
          no: {
            title: "No",
            description: "I do not need short-term cashflow.",
          },
          maybe: {
            title: "Maybe",
            description: "I might need it, but it is not a priority.",
          },
          yes: {
            title: "Yes",
            description: "Yes, I want more regular short-term income.",
          },
        },
      },
      horizon: {
        options: {
          short: {
            title: "Short (1-3 years)",
            description:
              "You want flexibility: likely withdrawals or nearby goals.",
          },
          medium: {
            title: "Medium (3-7 years)",
            description:
              "You can tolerate some fluctuation, but you do not want big surprises.",
          },
          long: {
            title: "Long (7+ years)",
            description:
              "You can let time work: you tolerate volatility and recoveries.",
          },
        },
      },
      risk: {
        toleranceTitle: "Risk tolerance",
        toleranceBody:
          "Plainly: how uncomfortable you are seeing the portfolio fall in the short term.",
        toleranceOptions: {
          low: {
            title: "Low",
            description: "I prefer contained moves. A -10% would weigh a lot.",
          },
          medium: {
            title: "Medium",
            description:
              "I accept moderate fluctuations if they make sense over the long term.",
          },
          high: {
            title: "High",
            description: "I am okay with ups and downs: I look long term.",
          },
        },
        drawdownTitle: "Key question",
        drawdownBefore: "If the portfolio is down",
        drawdownStrong: "-15%",
        drawdownAfter: "in a year, what do you do?",
        drawdownOptions: {
          sell: {
            title: "Sell",
            description: "I prefer stopping the loss and coming back later.",
          },
          wait: {
            title: "Wait",
            description: "I stay the course: I know it can recover over time.",
          },
          buy: {
            title: "Buy",
            description: "I use drawdowns if the strategy is still valid.",
          },
        },
        maxDrawdownTitle: "Tolerable drawdown threshold",
        maxDrawdownBefore:
          "What is the maximum temporary drop you can tolerate",
        maxDrawdownStrong: "without changing plan",
        maxDrawdownAfter: "?",
        maxDrawdownOptions: {
          "10": {
            title: "-10%",
            description: "Beyond that, staying invested becomes difficult.",
          },
          "20": {
            title: "-20%",
            description: "I accept an important drop if it makes sense.",
          },
          "30": {
            title: "-30%",
            description: "I am aware of it: I can handle it without panic.",
          },
          "40": {
            title: "-40%",
            description: "Very high tolerance for strong fluctuations.",
          },
          no_limit: {
            title: "I do not care about the drop",
            description:
              "I do not change plan for drawdowns, I look long term.",
          },
        },
        capacityTitle: "Risk capacity",
        capacityBody:
          "If you lose part of the capital, how much does it really affect your life, expenses, peace of mind and projects?",
        capacityOptions: {
          low: {
            title: "A lot",
            description: "A drop would affect me a lot: I prefer prudence.",
          },
          medium: {
            title: "Medium",
            description: "Manageable, but I do not want extreme volatility.",
          },
          high: {
            title: "Little",
            description: "The impact is limited: I can tolerate fluctuations.",
          },
        },
        sliderTitle: "Stability vs Growth",
        sliderBody: "0 = more stability • 100 = more growth and more fluctuation",
        stability: "Stability",
        growth: "Growth",
      },
      plan: {
        initialAmount: {
          label: "Initial amount",
          hint: "Indicative number. It helps understand the weight of the plan.",
          placeholder: "E.g. 10000",
        },
        periodic: {
          label: "Periodic contributions",
          hint: "If you expect to add capital over time.",
          placeholder: "Amount",
          none: "None",
          monthly: "Monthly",
          quarterly: "Quarterly",
          yearly: "Yearly",
        },
        dateConstraints: {
          label: "Date-related constraints (optional)",
          hint: "E.g. expected expenses, house, car, school, transfers.",
          placeholder: "Write a short note...",
        },
        liquidity: {
          label: "Scenario: you need 30% within 12 months",
          hint:
            "This helps understand how constrained you are by liquidity needs and risk capacity.",
          options: {
            no_problem: {
              title: "No, it is not a problem",
              description: "I could handle it without changing my plans.",
            },
            somewhat: {
              title: "It depends / somewhat",
              description: "I could do it, with some compromises.",
            },
            big_problem: {
              title: "Yes, it would be a problem",
              description:
                "I prefer avoiding risks that could force me to sell.",
            },
          },
        },
        incomeShock: {
          label: "Stress test: less stable income in 12 months",
          hint:
            "This helps understand whether an unexpected event could force you to sell at the worst time.",
          options: {
            no: {
              title: "No",
              description:
                "Even in a more uncertain period, I would not touch the portfolio.",
            },
            maybe: {
              title: "Maybe",
              description: "It depends: I might need to withdraw a part.",
            },
            yes: {
              title: "Yes",
              description:
                "I would probably need to use the portfolio to cover expenses.",
            },
          },
        },
      },
      extras: {
        experience: {
          label: "Experience (optional)",
          hint: "Only used to calibrate explanations and detail level.",
          placeholder: "— Select —",
          none: "None",
          basic: "Basic",
          intermediate: "Intermediate",
          advanced: "Advanced",
        },
        currency: {
          label: "Reference currency (optional)",
          hint: "The currency you usually think in.",
          placeholder: "— Select —",
        },
      },
      review: {
        statusPrefix: "Path status:",
        confirmBody:
          "By confirming, you save this step, close the investor profile and unlock the Portfolio step.",
        yesSaved: "Yes (note saved)",
        no: "No",
        rows: {
          objective: "Objective",
          horizon: "Horizon",
          risk: "Risk",
          drawdown: "Reaction to -15%",
          riskCapacity: "Risk capacity",
          incomeNeed: "Short-term cashflow",
          liquidity: "Scenario 30% within 12 months",
          incomeShock: "Income stress test (12 months)",
          maxDrawdown: "Maximum tolerable drawdown",
          stabilityGrowth: "Stability vs Growth",
          initialAmount: "Initial amount",
          periodic: "Periodic contributions",
          dateConstraints: "Date constraints",
          experience: "Experience",
          currency: "Currency",
        },
      },
      labels: {
        statuses: {
          not_started: "Not started",
          in_progress: "In progress",
          completed: "Completed",
        },
        objectives: {
          growth: "Growth",
          income: "Income",
          protection: "Protection",
          mix: "Mix",
        },
        horizons: {
          short: "Short (1-3 years)",
          medium: "Medium (3-7 years)",
          long: "Long (7+ years)",
        },
        risk: {
          low: "Low",
          medium: "Medium",
          high: "High",
        },
        drawdown: {
          sell: "Sell",
          wait: "Wait",
          buy: "Buy",
        },
        riskCapacity: {
          low: "High impact (prudence)",
          medium: "Medium impact",
          high: "Low impact (higher tolerance)",
        },
        experience: {
          none: "None",
          basic: "Basic",
          intermediate: "Intermediate",
          advanced: "Advanced",
        },
        incomeNeed: {
          no: "No",
          maybe: "Maybe",
          yes: "Yes",
        },
        liquidity: {
          no_problem: "Not a problem",
          somewhat: "It depends / somewhat",
          big_problem: "Yes, it would be a problem",
        },
        maxDrawdown: {
          "10": "-10%",
          "20": "-20%",
          "30": "-30%",
          "40": "-40%",
          no_limit: "I do not care about the drop",
        },
        frequency: {
          monthly: "Monthly",
          quarterly: "Quarterly",
          yearly: "Yearly",
          none: "None",
        },
      },
      loader: {
        titles: {
          computing: "Computing your risk profile",
          ready: "Risk profile ready",
          error: "We could not compute your risk profile",
        },
        subtitles: {
          computing:
            "This may take up to about 1 minute. You can keep using the app.",
          ready: "All set. You can continue.",
          error: "You can continue anyway, or retry.",
        },
        steps: ["Profile", "Risk", "Ready"],
        retry: "Retry",
        dashboard: "Go to Dashboard",
      },
    },
    portfolioBuilder: {
      entry: {
        eyebrow: "Portfolio",
        title: "How do you want to start?",
        intro:
          "You can build a portfolio from scratch, or start from one you already have and import it from a dedicated page.",
        createTitle: "Create from scratch",
        createDescription:
          "Start from the guided wizard: choose risk, preferences and structure, then generate the proposal.",
        createCta: "Create from scratch",
        importTitle: "Import an existing portfolio",
        importDescription:
          "If you already have a portfolio, you can use a dedicated page to upload CSV, PDF or enter ISINs manually.",
        importCta: "Go to import",
        importHelper: "You can use the dedicated import path right away.",
        premiumTitle: "Available with Premium",
      },
      title: "Portfolio",
      introBefore:
        "Enter only what you really want to decide. If you leave something empty,",
      introStrong: "Unmatt completes",
      introAfter:
        "the missing values coherently with your profile.",
      optional: "Optional",
      optionalShort: "opt",
      deleteConfirm: "Do you confirm you want to delete this portfolio?",
      deleting: "Deleting...",
      deletePortfolio: "Delete portfolio",
      viewProposal: "View proposal",
      actions: {
        editAnswers: "Edit answers",
        back: "Back",
        next: "Next",
        generating: "Generating...",
        generate: "Generate portfolio",
      },
      steps: {
        base: {
          title: "Base",
          desc: "Risk, geography, currency and amounts, if you want to set them.",
        },
        allocation: {
          title: "Allocation",
          desc: "Template or custom percentages, if you want to force them.",
        },
        extras: {
          title: "Extra",
          desc: "Currency hedge, instruments and notes, if you want to refine.",
        },
        review: {
          title: "Review",
          desc: "Check everything and generate the proposal.",
        },
      },
      help: {
        trigger: "Quick guide",
        academyCta: "Go to Academy to learn more",
        base: {
          title: "What you are setting here",
          intro:
            "Here you define the starting preferences: general portfolio profile and the context used to build it.",
          points: [
            "Risk: more stability usually means fewer fluctuations; more growth means more movement over time.",
            "Income: accumulation reinvests, distribution tends to pay coupons or dividends when expected.",
            "Base currency and geographies help clarify how you want to read the portfolio and where you want more focus.",
          ],
          academyHint:
            "If you want to clarify concepts like risk, accumulation or distribution:",
        },
        allocation: {
          title: "How to read allocation",
          intro:
            "Here you decide whether to leave the mix automatic or manually set the main percentages.",
          points: [
            "Equities: they aim more at growth, but can fluctuate more in the short term.",
            "Bonds: they usually help make the portfolio more stable than a portfolio made only of equities.",
            "If you enter manual percentages, they must add up to 100%; if you leave them empty, Unmatt completes everything automatically.",
          ],
          academyHint:
            "If you want to better understand equities, bonds, cash and commodities:",
        },
        extras: {
          title: "What these choices are for",
          intro:
            "This step refines the portfolio with more specific preferences, only if you want to intervene.",
          points: [
            "Currency hedging reduces the effect of currency swings when investing in foreign instruments, but it is not always necessary.",
            "Instruments: you can leave the automatic setting or indicate if you prefer a simpler structure.",
            "Preferences: here you can write practical constraints, for example what to avoid or what to overweight.",
          ],
          academyHint:
            "If you want to clarify terms like currency hedging or instruments:",
        },
        review: {
          title: "What you are checking here",
          intro:
            "You are not buying anything yet: you are checking that the main choices are coherent before generating.",
          points: [
            "Automatic items will be completed by Unmatt coherently with your profile.",
            "If something does not convince you, you can go back and change only that point.",
            "Once generated, the proposal turns these preferences into a concrete and readable structure.",
          ],
          academyHint:
            "If you want to better understand the meaning of the choices before generating:",
        },
      },
      base: {
        objectiveTitle: "What is this portfolio for?",
        objectiveBody:
          "Choose the main purpose: it guides construction without becoming a rigid command.",
        objectives: {
          capital_preservation: {
            title: "Capital preservation",
            desc: "Priority goes to stability and capital defense.",
          },
          moderate_growth: {
            title: "Balanced growth",
            desc:
              "You seek growth while maintaining a balance between equities and more stable components.",
          },
          long_term_growth: {
            title: "Equity-oriented growth",
            desc:
              "Give equities more room to pursue long-term growth, accepting wider fluctuations when compatible with your profile.",
          },
          income: {
            title: "Income / periodic cashflow",
            desc: "You want to favor instruments that may generate flows.",
          },
          cash_parking: {
            title: "Cash parking",
            desc: "You want a very prudent solution for temporary capital.",
          },
          mixed_or_unsure: {
            title: "Mix / not sure",
            desc: "Let Unmatt balance the priorities.",
          },
        },
        incomeNeed: {
          label: "Do you need the portfolio to generate periodic income?",
          hint: "This clarifies whether you prefer accumulation or cashflows.",
          options: {
            none: {
              title: "No, I prefer accumulation",
              desc: "You prefer reinvestment and capital growth.",
            },
            nice_to_have: {
              title: "Yes, if possible",
              desc: "It would be useful, but should not dominate construction.",
            },
            important: {
              title: "Yes, it is important",
              desc: "Periodic income is a concrete priority.",
            },
            unknown: {
              title: "I do not know",
              desc: "Let Unmatt decide from the rest of the profile.",
            },
          },
        },
        yield: {
          label: "Income preference",
          hint: "If you are not sure, leave it empty or choose I do not know.",
          auto: "Use automatic setting",
          accumulation: "Accumulation",
          distribution: "Distribution",
          dontKnow: "I do not know",
        },
        horizon: {
          label: "How long do you expect to allocate this capital to the portfolio?",
          hint: "This does not change your risk profile: it helps build the portfolio.",
          options: {
            lt_12m: {
              title: "Less than 12 months",
              desc: "You need high flexibility.",
            },
            "1_3y": {
              title: "1-3 years",
              desc: "Short horizon, better to avoid excessive surprises.",
            },
            "3_7y": {
              title: "3-7 years",
              desc: "You can accept a bit more movement.",
            },
            gt_7y: {
              title: "More than 7 years",
              desc: "The capital can work for longer.",
            },
          },
        },
        withdrawal: {
          label: "Will you need part of this capital in the coming months/years?",
          hint: "If yes, enter it as an expected withdrawal: for now we manage one.",
          noTitle: "No",
          noDesc: "You do not expect meaningful withdrawals from this capital.",
          yesTitle: "Yes",
          yesDesc: "You have a possible expense or withdrawal to consider.",
          amountPlaceholder: "Expected amount",
          probability: {
            certain: "Certain",
            probable: "Probable",
            possible: "Possible",
          },
        },
        riskUsage: {
          label: "How much should this portfolio use your risk profile?",
          hint:
            "The calculated profile remains the maximum. Objective, horizon and withdrawals may make the portfolio more defensive.",
          profileLabel: "Calculated maximum profile",
          profileFallback: "not available",
          options: {
            auto: {
              title: "I do not know, suggest it",
              desc:
                "Unmatt chooses a coherent use of the profile based on objective, horizon and liquidity.",
            },
            profile_consistent: {
              title: "Consistent with my profile",
              desc:
                "Use the upper part of the risk range fully but reasonably, consistently with objective and horizon.",
            },
            more_defensive: {
              title: "More defensive than my profile",
              desc:
                "Reduces risk and may retain a limited, diversified equity allocation.",
            },
            capital_protection: {
              title: "Capital protection",
              desc:
                "Prioritizes defensive bonds and money-market instruments, excluding equities.",
            },
          },
          conflict: {
            title: "Growth and capital protection",
            body:
              "Capital protection takes priority: the proposal will not include equities. To retain a limited allocation, choose More defensive than my profile.",
          },
          allEquity: {
            eyebrow: "Choice independent of profile",
            title: "I want a 100% equity portfolio",
            body:
              "You can request it even when your profile, objective, horizon, income needs or withdrawals would suggest a more defensive portfolio.",
            action: "Choose 100% equities",
            selected: "100% equities selected",
            modalEyebrow: "Explicit confirmation",
            modalTitle: "Confirm a 100% equity portfolio?",
            modalBody:
              "Your investor profile will not change. This portfolio will have a strategic target of 100% equities, with no bonds, commodities or strategic cash, even if your other answers indicate more defensive needs. Its value may fluctuate significantly and incur substantial losses; any residual cash may result only from whole-share execution.",
            cancel: "Cancel",
            confirm: "Confirm 100% equities",
          },
        },
        currency: {
          label: "Portfolio currency",
          hint:
            "Pre-filled from your profile. Change it only if you want to read this portfolio in another currency.",
          auto: "Use profile currency",
        },
        amounts: {
          label: "Initial capital",
          hint:
            "Enter the capital you want to invest now. To generate an executable whole-share proposal, a minimum initial capital may be required.",
          minWarning:
            "Recommended minimum amount: 500 in the base currency. Below that, we cannot build a reliable proposal.",
          amountPlaceholder: "Initial capital",
        },
        geoTitle: "Geographic areas",
        geoBody:
          "Choose the areas you would like to emphasize: a Global base stays diversified and may still include the USA and emerging markets.",
        geos: {
          global: "Global",
          switzerland: "Switzerland",
          usa: "USA",
          europe: "Europe",
          emerging: "Emerging Markets",
          asia: "Asia",
        },
      },
      allocation: {
        title: "Optional manual allocation",
        emptyNotice:
          "Manual allocation is a strong preference, but it will be followed only if compatible with the risk profile and technical constraints.",
        custom: "I want to enter custom percentages",
        customDesc:
          "We will use them as a strong preference, adapting them if they exceed the profile.",
        equities: "Equities (%)",
        bonds: "Bonds (%)",
        commodities: "Commodities (%)",
        cash: "Cash (%)",
        warningPrefix: "Current sum:",
        warningSuffix: "It must be 100% to be sent.",
        automatic: "Use automatic allocation",
        automaticDesc:
          "Unmatt builds the allocation coherently with profile, objective and constraints.",
        allEquityTitle: "Allocation fixed at 100% equities",
        allEquityBody:
          "You confirmed a choice independent of your profile. Percentages cannot be edited in this step.",
        allEquitySummary:
          "Equities 100% · Bonds 0% · Commodities 0% · Cash 0%",
        warnings: {
          equity:
            "This preference exceeds the equity limit of your profile. Unmatt will use it as guidance, but adapt it.",
          commodities:
            "This preference exceeds the commodity limit of your profile. Unmatt will adapt it.",
          cash:
            "This preference has less cash than the minimum required by your profile. Unmatt will adapt it.",
        },
      },
      extras: {
        academyCta: "Learn more in the Academy",
        hedge: {
          label: "Currency hedging",
          hint:
            "This is different from base currency: it defines how much to reduce FX risk on foreign instruments.",
          help:
            "Hedging limits the effect of currency movements, especially in the defensive allocation. If you prefer not to choose, Unmatt evaluates the most coherent solution.",
          auto: "Guide me through the choice",
          dontKnow: "Guide me through the choice",
          none: "I accept unhedged global currency exposure",
          bondsOnly: "Reduce it mainly on the defensive part",
          reduce_fx_risk: "Reduce currency risk where possible",
        },
        instruments: {
          label: "Instrument style",
          hint:
            "This choice is about instrument type, not asset allocation. An ETF can provide equity, bond, cash-like or commodity exposure.",
          help:
            "ETFs/ETCs combine multiple exposures in one instrument, while an individual bond represents one issuer and one specific maturity.",
          auto: "Guide me through the choice",
          dontKnow: "Guide me through the choice",
          etfOnly: "Diversified ETFs/ETCs, including equity ETFs",
          etfPlusBonds: "ETFs/ETCs + individual bonds",
        },
        preferenceTags: {
          label: "Thematic preferences (optional)",
          hint:
            "Each theme can receive a dedicated allocation: choose fewer if you prefer a more streamlined proposal.",
          placeholder: "Select a theme",
          remove: "Remove preference",
          limit: "Maximum 3 preferences",
        },
        note: {
          label: "Additional context (optional)",
          hint:
            "Add any nuance that may help shape the proposal; percentages and exclusions remain guidance rather than automatic rules.",
          placeholder: "Add a short context note...",
        },
        premiumTitle: "Premium (example)",
        premiumBody:
          "Automatic rebalancing and advanced rules may become a premium service.",
      },
      review: {
        existingResult:
          "A saved portfolio already exists: you can regenerate it or edit the parameters.",
        automaticNotice:
          "If something is automatic, you can leave it as is: Unmatt will complete it when you generate.",
        automatic: "automatic",
        defaultPrefix: "default:",
        none: "None",
        yes: "Yes",
        no: "No",
        adaptSuffix: "— to be adapted to the profile",
        allEquityNotice:
          "You explicitly chose a 100% equity portfolio independently of your profile. Your investor profile remains unchanged.",
        rows: {
          objective: "Objective",
          incomeNeed: "Periodic income",
          horizon: "Horizon",
          withdrawals: "Planned withdrawals",
          maxProfile: "Maximum profile",
          riskUsage: "Risk usage",
          yield: "Income",
          currency: "Currency",
          geos: "Geographies",
          amount: "Amount",
          hedge: "Currency hedge",
          instruments: "Instruments",
          allocation: "Allocation preference",
          preferenceTags: "Thematic preferences",
          note: "Notes",
        },
      },
      labels: {
        objectives: {
          capital_preservation: "Capital preservation",
          moderate_growth: "Balanced growth",
          long_term_growth: "Equity-oriented growth",
          income: "Income / periodic cashflow",
          cash_parking: "Cash parking",
          mixed_or_unsure: "Mix / not sure",
        },
        incomeNeed: {
          none: "No, I prefer accumulation",
          nice_to_have: "Yes, if possible",
          important: "Yes, it is important",
          unknown: "I do not know",
        },
        horizon: {
          lt_12m: "Less than 12 months",
          "1_3y": "1-3 years",
          "3_7y": "3-7 years",
          gt_7y: "More than 7 years",
        },
        riskUsage: {
          auto: "I do not know, suggest it",
          profile_consistent: "Consistent with my profile",
          more_defensive: "More defensive than my profile",
          capital_protection: "Capital protection",
          all_equity: "100% equities, by my explicit choice",
        },
        withdrawalProbability: {
          certain: "Certain",
          probable: "Probable",
          possible: "Possible",
        },
        yields: {
          accumulation: "Accumulation",
          distribution: "Distribution",
          dont_know: "I do not know",
        },
        hedge: {
          dont_know: "Guide me through the choice",
          none: "I accept unhedged global currency exposure",
          bonds_only: "Reduce it mainly on the defensive part",
          all: "Reduce currency risk where possible",
        },
        instruments: {
          dont_know: "Guide me through the choice",
          etf_only: "Diversified ETFs/ETCs, including equity ETFs",
          etf_plus_bonds: "ETFs/ETCs + individual bonds",
        },
      },
      loader: {
        titles: {
          computing: "Generating your portfolio",
          ready: "Portfolio ready",
          error: "We could not generate your portfolio",
        },
        subtitles: {
          computing:
            "This may take up to about 5 minutes. You can keep using the app.",
          ready: "All set. You can continue.",
          error: "You can continue anyway, or retry.",
        },
        steps: ["Analysis", "Signals", "Ready"],
        retry: "Retry",
        dashboard: "Go to Dashboard",
      },
    },
    expertPage: {
      header: {
        kicker: "Human review",
        title: "Talk to an expert",
        body:
          "Get a human second opinion or support in finalizing your portfolio and making a potential purchase with a licensed adviser.",
        cta: "New request",
      },
      method: {
        kicker: "How it works",
        steps: [
          {
            title: "Send your question",
            body: "Select the portfolio and explain what you would like to explore.",
          },
          {
            title: "Expert review",
            body: "An expert affiliated with Unmatt reviews the request and, if you wish, helps you finalize the portfolio.",
          },
          {
            title: "Response",
            body: "You will find the response in your history; during the call, you can also discuss the steps for purchasing through a licensed adviser.",
          },
        ],
      },
      summary: {
        total: "Total",
        open: "Open",
        inReview: "In review",
        completed: "Completed",
      },
      history: {
        title: "Your requests",
        active: (count: number) => `${count} active`,
        completed: (count: number) => `${count} completed`,
      },
      status: {
        draft: "Draft",
        submitted: "Submitted",
        inReview: "In review",
        completed: "Completed",
        cancelled: "Cancelled",
      },
      fields: {
        portfolioId: "Portfolio",
        userQuestion: "Question for the expert",
        phoneCall: "Phone call",
      },
      form: {
        kicker: "New request",
        title: "Write to the expert",
        body:
          "Choose the portfolio and describe your main question. We will update the request history.",
        questionPlaceholder:
          "E.g. I would like to better understand this portfolio's main risks and what I should monitor.",
        noPortfolio: "No linked portfolio",
        defaultPortfolio: "default",
        validation: "Enter a question for the expert.",
        saveError: "I could not create the request.",
        cancelError: "I could not cancel the request.",
        saving: "Sending...",
        submit: "Send request",
        cancel: "Cancel",
        phoneCallTitle: "Request a phone call",
        phoneCallBody:
          "With Premium, you can request a phone call with an expert affiliated with Unmatt every 6 months, including support in finalizing the portfolio and considering a purchase with a licensed adviser. We will contact you by email to arrange the day, time and phone number.",
        disclaimer:
          "The review is for informational and educational purposes. Any portfolio finalization and purchase take place with a licensed adviser under the agreed service.",
      },
      empty: {
        kicker: "Empty history",
        title: "No review requested yet.",
        body:
          "When you want a second human reading, create a request and you will find its status here.",
        cta: "New request",
      },
      cards: {
        createdAt: "Created",
        updatedAt: "Updated",
        notLinked: "Not linked",
        pendingReport:
          "Report not available yet. The request stays in history and will be updated when completed.",
        cancel: "Cancel request",
        phoneCallRequested: "Requested",
        phoneCallNotRequested: "Not requested",
      },
      conversation: {
        title: "Conversation",
        you: "You",
        expert: "Unmatt expert",
        placeholder: "Write a reply or ask for clarification…",
        send: "Send message",
        sending: "Sending…",
        replyError: "I could not send the message.",
        closed: "The review is complete. The conversation remains available in your history.",
      },
      report: {
        kicker: "Human report",
        fallbackTitle: "Expert report",
        strengths: "Strengths",
        weaknesses: "Weaknesses",
        monitoring: "To monitor",
        notes: "Expert notes",
      },
    },
    portfolioWidgets: {
      wallet: {
        title: "Live portfolio performance",
        subtitle:
          "Quantity-based: compares current value with value at creation prices.",
        loading: "Loading...",
        noData: "No performance data available.",
        labels: {
          base: "Base",
          coverage: "Coverage",
          updated: "Updated",
          created: "Created",
          invested: "Invested capital",
          current: "Current value",
          returnFromStart: "Return from start",
          notes: "Notes",
        },
        notes: {
          residualCash:
            "Residual cash due to whole-share rounding, not invested.",
          partialCoverage:
            "Coverage below 100%: some assets could not be priced.",
        },
      },
      performanceAsset: {
        title: "Performance per instrument",
        loadingSubtitle: "Loading performance for each instrument...",
        emptyTitle: "Performance",
        emptySubtitle:
          "No performance data available: portfolio or snapshot is missing.",
        subtitle:
          "Prices in instrument currency. Performance excludes FX impact.",
        asOf: "Updated",
        openSheet: "Open sheet",
        columns: {
          name: "Name",
          isin: "ISIN",
          weight: "Weight",
          then: "Then",
          now: "Now",
          ccy: "Currency",
          perf: "Perf",
        },
      },
      snapshot: {
        title: "Range performance",
        subtitle:
          "Hypothetical return for the selected period, weight-based and close-to-close.",
        loading: "Loading...",
        noData: "No snapshot data available.",
        custom: "Custom",
        start: "Start",
        end: "End",
        endTitle: "End date is calculated by the server",
        base: "Base",
        updated: "Updated",
        coverage: "Coverage",
        range: "Range",
        requestedStart: "Requested start",
        serverUsed: "Server used",
        days: "day(s)",
        missing: "Missing",
        finalValue: "Hypothetical final value",
        periodReturn: "Return over period",
        annualReturn: "Average annual return",
        partialCovered: "Partial",
        covered: "covered",
        closeToClose: "Close-to-close",
        annualized: "Annualized",
        longerRanges: "Meaningful on longer ranges",
        topContributors: "Top contributors over the period",
        contributorsHint: "weight - period return - contribution",
        openSheet: "Open sheet",
        noHoldings: "No holdings available.",
        notes: "Notes",
        partialCoverage: "Partial coverage:",
        missingHoldings: "Missing holdings:",
      },
    },
    assetDetail: {
      title: "Asset detail",
      subtitlePrefix: "Instrument detail for:",
      back: "Back",
      copyIsin: "Copy ISIN",
      copyTicker: "Copy ticker",
      copied: "Copied",
      copyFailed: "Copy failed",
      loadFailed: "Could not load",
      error: "Error",
      marketProfile: "Market profile",
      priceTrend: "Price trend",
      chartUnavailable: "Chart unavailable",
      points: "points",
      asOf: "as of",
      lastClose: "Last close",
      periodPerformance: "Range performance",
      periodPerformanceFrom: "from",
      periodPerformanceTo: "to",
    },
    marketProfile: {
      title: "Market profile",
      country: "Country:",
      accumulating: "Accumulating",
      distributing: "Distributing",
      inferred: "inferred",
      price: "Price",
      range: "Range",
      beta: "Beta",
      marketCap: "Market cap",
      lastDividend: "Last dividend",
      dividendYield: "Dividend yield",
      earningsPerShare: "Earnings per share",
      peRatio: "Price/earnings ratio",
      profitMargin: "Profit margin",
      returnOnEquity: "Return on equity",
      movingAverage50: "50-day moving average",
      movingAverage200: "200-day moving average",
      fundAssets: "Fund assets",
      distributionYield: "Distribution yield",
      launchDate: "Launch date",
      issuer: "Issuer",
      benchmark: "Benchmark",
      distributionFrequency: "Distribution frequency",
      domicile: "Domicile",
      ongoingCharge: "Ongoing charge",
      holdingsCount: "Holdings count",
      fundCategory: "Fund category",
      volume: "Volume",
      sector: "Sector",
      industry: "Industry",
      identifiers: "Identifiers",
      exchange: "Exchange:",
      facts: "Facts",
      employees: "Employees:",
      trading: "Trading:",
      adrFund: "ADR/Fund:",
      noAdr: "no ADR",
      fund: "Fund",
      noFund: "no Fund",
      yes: "yes",
      no: "no",
      locationContact: "Location & contact",
      address: "Address:",
      phone: "Phone:",
      website: "Website:",
      description: "Description",
      rawJson: "Raw JSON",
    },
    marketIdeas: {
      eyebrow: "Ideas",
      title: "Ideas to explore",
      intro:
        "Explore signals selected by Unmatt and instruments proposed by the community.",
      unmattSourceTab: "From Unmatt",
      communitySourceTab: "From the community",
      updated: "Updated",
      expires: "Next update by",
      empty: "No weekly signals are available.",
      emptyArchive: "Completed ideas will appear here with their final result.",
      activeTab: "In progress",
      archiveTab: "Archive",
      ideaDate: "Published on",
      resultDate: "Final result on",
      inProgress: "Under observation",
      awaitingClose: "Awaiting closing price",
      completed: "Completed",
      sentiment: "News tone",
      sentimentScale: "out of 1",
      sentimentNote:
        "Shows how positive or negative the analysed content is. It is not a price forecast.",
      toneLabels: {
        positive: "Positive",
        negative: "Negative",
        mixed: "Mixed",
      },
      mentions: "items analysed",
      why: "Why it matters",
      referenceAsset: "Reference instrument",
      sources: "Sources",
      performance: "Subsequent performance",
      awaiting: "Pending",
      sinceIdea: "Since the idea date",
      sevenDays: "7 days",
      finalResult: "15-day result",
      simulate: "Simulate in portfolio",
      simulationEyebrow: "Simulation",
      simulationTitle: "Evaluate the impact on your portfolio",
      simulationIntro:
        "Choose the portfolio and the amount you are considering. You will see the full preview before deciding whether to apply the change.",
      portfolioLabel: "Portfolio",
      amountLabel: "Amount to simulate",
      additionalAmountLabel: "Additional amount",
      alreadyHeld:
        "This instrument is already held: the simulation will increase its current amount.",
      continueToPreview: "Prepare preview",
      noPortfolio: "Create or import a portfolio before starting the simulation.",
      simulationFooter:
        "The simulation does not modify your portfolio and is not a recommendation to buy.",
      close: "Close",
      directions: {
        positive: "Positive sentiment",
        negative: "Negative sentiment",
        mixed: "Mixed sentiment",
      },
      disclaimer:
        "These signals describe what is attracting market attention. They are not recommendations to buy or sell.",
      community: {
        title: "Community ideas",
        intro:
          "Suggest an instrument for review or follow checks already in progress. An idea can be simulated in a portfolio only after Unmatt approval.",
        propose: "Suggest an instrument",
        formTitle: "Share an idea",
        formIntro:
          "Tell us which instrument to review and why. The submission is anonymous unless you choose to show your nickname.",
        instrumentName: "Instrument name",
        instrumentPlaceholder: "E.g. VanEck Video Gaming and eSports",
        identifier: "ISIN or symbol, if known",
        identifierPlaceholder: "E.g. IE00BYWQWR46 or AAPL.US",
        identifierHelp:
          "If the instrument is recognized, its name and main characteristics are filled in automatically.",
        motivation: "Why should it be reviewed?",
        motivationPlaceholder:
          "Briefly explain what makes this instrument worth reviewing.",
        ownsInstrument: "I already hold it in my portfolio",
        submit: "Submit idea",
        submitting: "Submitting…",
        cancel: "Cancel",
        empty: "No community ideas are available.",
        communityIdea: "Community idea",
        proposedBy: "Proposed by",
        submittedOn: "Submitted on",
        submittedByMe: "Submitted by you",
        identifierLabel: "Submitted identifier",
        instrumentDetails: "Instrument details",
        approvedInstrument: "Verified instrument",
        unmattResponse: "Review outcome",
        integrate: "Simulate in portfolio",
        waiting:
          "Portfolio integration becomes available only if Unmatt approves the instrument and activates it in the universe.",
        statuses: {
          submitted: "Submitted",
          under_review: "Under review",
          approved: "Approved",
          rejected: "Not approved",
        },
        submitSuccess:
          "Idea submitted. It will appear in the community after Unmatt has reviewed and approved it.",
        submitError: "The idea could not be submitted.",
        openLimit:
          "You already have five open submissions. Wait for a decision before adding another.",
        shareNicknameAs: "Publish as",
        shareNicknameHelp:
          "This choice applies only to this idea. Leave it unchecked to stay anonymous.",
        nicknameMissing:
          "Would you like to sign the idea publicly with a nickname?",
        setNickname: "Set a nickname",
        nicknameRequired:
          "Set a nickname in your profile before sharing it.",
        anonymous: "Anonymous",
        privacy:
          "Your email address is never shown publicly.",
      },
    },
    macroReport: {
      title: "Scenario",
      generated: "Generated",
      expires: "Expires",
      reportId: "Report ID",
      reportMeta: "Update",
      languages: "Languages",
      reportEyebrow: "Full read",
      footerNote:
        "Report generated automatically from available macro data.",
      emptyBody:
        "No report available: endpoint empty or report not generated yet.",
      purpose: "What it is for",
      introTitle:
        "This macro report helps you read the context before deciding.",
      introBody:
        "It summarizes what is happening across growth, inflation, rates and market risk, helping you understand which forces may affect markets and your portfolio today.",
      cards: [
        {
          title: "Context",
          note: "Shows the macro forces currently moving markets.",
        },
        {
          title: "Practical impact",
          note: "Helps you understand where risk may increase or decrease.",
        },
        {
          title: "More informed choices",
          note:
            "Helps you separate meaningful signals from short-term market noise.",
        },
      ],
      howTitle: "How to read it",
      howItems: [
        "Report: complete and updated view of the macro context.",
        "Simple guide: more readable, less technical version.",
        "Macro pulse: quick table to catch the key signals immediately.",
      ],
      tabs: {
        report: "Report",
        newbie: "Simple guide",
        pulse: "Macro pulse",
        edge: "Summary",
        news: "News",
        sources: "Sources",
      },
      tabTitles: {
        report: "Full report",
        newbie: "Simple guide",
        pulse: "Key points",
        edge: "Operational summary",
        news: "Market news",
        sources: "Data used",
      },
      news: {
        empty: "No selected news in this edition.",
        relevance: "Why it matters",
        openArticle: "Open source",
      },
      sourceLabels: {
        provider: "Economic and financial data collected from selected specialist sources.",
        selectedSources: "Specialist sources",
        economicEvents: "Economic events",
        interestRates: "Reference and policy rates",
        fundingStress: "Funding stress indicators",
        macroIndicators: "Structural macro indicators",
        news: "Selected economic news",
        model: "Editorial model",
        items: "{count} items used",
        unavailable: "Data unavailable in this edition.",
      },
      empty: {
        reportText: "reportText is empty.",
        newbieText: "newbieText is empty.",
        enrichmentText: "enrichmentText is empty.",
        edgeTileText: "edgeTileText is empty.",
        executiveTakeaway: "executiveTakeaway is empty.",
        weoParsed: "weoRaw is empty or not parseable.",
        webContextRaw: "webContextRaw is empty.",
      },
      sidebar: {
        executive: "Summary",
        rawSnapshot: "Raw Snapshot (debug)",
        docInfo: "Document info",
      },
    },
    portfolioProposal: {
      header: {
        title: "Portfolio proposal",
        subtitle: "Built around your profile and your goals.",
        unavailableTitle: "Proposal unavailable",
        unavailableBody:
          "I cannot find a saved proposal, or generation failed.",
        errorPrefix: "Error",
        backToPortfolio: "Back to Portfolio step",
        newProposal: "New proposal",
      },
      profileChangedNotice: {
        title: "Profile updated",
        body:
          "Warning: the investor profile has been updated. Consider the potential impact on the portfolio: rebalancing is recommended.",
        profileUpdatedAt: "Profile",
        portfolioUpdatedAt: "Portfolio",
        cta: "Go to rebalance",
      },
      policyAlignmentNotice: {
        title: "Portfolio imported without changes",
        body:
          "Some exposures differ from the criteria Unmatt would currently apply to your profile. The portfolio has been preserved in full.",
        keep: "Keep as is",
        improve: "Improve with Unmatt",
        fxBody: "Difference from the requested currency hedge:",
        fxUnverified: "hedge not verifiable:",
      },
      sourceImportNotice: {
        title: "Differences from your imported portfolio",
        body:
          "A position-by-position comparison of the imported portfolio and the improved proposal.",
        removedTitle: "Removed positions",
        addedTitle: "Added positions",
        proposalTitle: "Positions in the improved proposal",
        removedCount: "removed",
        addedCount: "added",
        proposalCount: "in the proposal",
        importedWeight: "Imported weight",
        proposedWeight: "Proposed weight",
        importedAmount: "Imported amount",
        proposedAmount: "Proposed amount",
        unknownInstrument: "Unidentified instrument",
        reasons: {
          USER_REQUESTED_EXCLUSION: "Excluded at your request",
          UNRESOLVABLE_INSTRUMENT: "ISIN unavailable in our systems",
          EXCLUDED_BY_FX_POLICY: "Currency hedge not aligned with the base currency",
          RECOGNIZED_NOT_SELECTED: "Recognized instrument, not selected in the proposal",
        },
      },
      preferenceAlignmentNotice: {
        title: "Preferences not represented",
        body:
          "Some expressed preferences are not represented in the proposal's final composition:",
        blocked: "Not compatible with the current constraints",
        notSelected: "Not selected in the final proposal",
      },
      narrative: {
        whyTitle: "Why this portfolio",
        warningsTitle: "Things to consider",
        manualChangesTitle: "Composition changed",
        manualChangesExplanation:
          "You directly changed instruments or amounts. The displayed composition reflects the applied changes; the strategic rationale will be updated with the next Unmatt-guided proposal.",
        manualChangesBody:
          "To update the strategic rationale as well, generate a new Unmatt-guided proposal.",
        capitalProtectionWarning:
          "Capital protection is an objective, not a guarantee. Defensive instruments can also fluctuate or incur losses.",
        strategyFallback:
          "The allocation spreads risk across equities, bonds, cash and diversifying assets to build a clearer, more sustainable path over time.",
      },
      tabs: {
        composition: "Portfolio composition",
        instruments: "Recommended instruments",
        performance: "Performance",
        analysis: "Allocation",
      },
      composition: {
        categoriesToggle: "Categories",
        needsToggle: "Needs",
        costsToggle: "Costs",
        totalValue: "Total value",
        riskIndicator: "Risk indicator",
        highRisk: "High",
        lowRisk: "Low",
        position: "Position",
        riskLabels: {
          conservative: "Conservative",
          balanced: "Balanced",
          aggressive: "Aggressive",
        },
        categories: {
          Azioni: {
            label: "Equities",
            description:
              "To grow your savings over the long term by investing in leading global companies.",
          },
          Obbligazioni: {
            label: "Bonds",
            description:
              "To protect capital and reduce the portfolio's overall volatility.",
          },
          "Materie prime": {
            label: "Commodities",
            description:
              "To diversify with real assets that can help in extreme scenarios.",
          },
          Crypto: {
            label: "Crypto",
            description:
              "High-volatility satellite exposure kept within a limited share of the portfolio.",
          },
          "Prodotti strutturati": {
            label: "Structured products",
            description:
              "Certificates and other instruments whose return and risk depend on specific contractual conditions.",
          },
          Liquidita: {
            label: "Cash",
            description:
              "Includes money-market instruments and available cash in the portfolio.",
          },
        },
        needs: {
          Crescita: {
            label: "Growth",
            description:
              "To grow your savings with a core oriented to the long term.",
          },
          Risparmio: {
            label: "Savings",
            description:
              "To protect capital and support nearer expenses and goals.",
          },
          "Integrazione del reddito": {
            label: "Income support",
            description:
              "To keep flexibility, diversification and continuity over time.",
          },
        },
        mainTipBefore:
          "The number of instruments alone does not measure diversification. The",
        mainTipStrong: "geographic and sector views",
        mainTipAfter:
          "show the underlying exposures and help identify potential overlaps.",
        geographicTitle: "Geographic distribution",
        geographicSubtitle: "Look-through regional exposure of the equity instruments",
        sectorTitle: "Sector distribution",
        sectorSubtitle: "Sector allocation of the equity instruments",
        readingTip:
          "The geographic and sector view helps you understand where the portfolio is really concentrated, beyond individual ETF names.",
        productCost: {
          title: "Estimated annual product cost",
          annualRate: "Observed annual rate",
          annualAmount: "Estimate on initial capital",
          coverage: "Data coverage",
          unavailable: "Cost data is not yet available for the selected instruments.",
          note:
            "Weighted estimate based on available current product charges; the amount uses the saved initial capital. It excludes trading fees, spreads, taxes and advisory costs.",
        },
      },
      healthCheck: {
        kicker: "Automatic check",
        title: "Portfolio health",
        automatic: "Auto",
        scoreAria: "Portfolio Health Score",
        everyDays: "Automatic check every {days} days",
        routingNote:
          "If something needs attention, we route you to the most useful next step: diagnosis or rebalance.",
        lastCheck: "Last check",
        nextCheck: "Next",
        unavailableTitle: "Health Check unavailable",
        unavailableBody:
          "The automatic state will appear as soon as the backend computes the next portfolio check.",
        lockedTitle: "Available with Premium",
        premiumBadge: "Premium",
        status: {
          healthy: "Very good",
          watch: "Good, keep monitoring",
          attention: "Needs improvement",
          critical: "Needs attention",
        },
        statusSummary: {
          healthy: "The overall portfolio structure is solid.",
          watch: "The structure is sound, with a few areas to monitor.",
          attention: "Some areas require a review.",
          critical: "The portfolio requires a thorough review.",
        },
        findings: {
          none: "No priority issues detected.",
          one: "We found 1 area worth reviewing.",
          many: "We found {count} areas worth reviewing.",
        },
        findingLabel: "Needs review",
        riskTitle: "Overall risk",
        riskHelp:
          "This describes the expected range of fluctuations and is separate from portfolio health.",
        actions: {
          diagnosis: "View full diagnosis",
          rebalance: "Review rebalance",
        },
        driverTitles: {
          profile_changed: "Investor profile updated",
          risk_profile_mismatch: "Profile alignment",
          user_directed_risk_override: "Personal risk choice",
          allocation_drift: "Weights to realign",
          high_concentration: "Portfolio concentration",
          high_currency_exposure: "Currency exposure",
          high_market_risk: "Equity exposure",
          data_coverage: "Data coverage",
        },
        drivers: {
          portfolio_ok: "The portfolio is coherent across the main checks.",
          profile_changed:
            "The investor profile changed after the latest portfolio update.",
          risk_profile_mismatch:
            "The portfolio risk is not fully aligned with the profile.",
          user_directed_risk_override:
            "You explicitly chose a 100% equity portfolio above the level indicated by your profile.",
          allocation_drift:
            "Portfolio weights moved away from the initial reference.",
          high_concentration:
            "Concentration in a few instruments deserves a review.",
          good_diversification:
            "Diversification across instruments is well distributed.",
          high_currency_exposure:
            "Currency exposure outside the base currency is significant.",
          high_market_risk:
            "The equity share is high versus the reference profile.",
          data_coverage:
            "Some instrument data is incomplete or hard to read.",
          good_data_coverage:
            "Instrument data is complete for the automatic check.",
        },
      },
      instruments: {
        tipBefore:
          "Product charges affect returns over time. Click",
        tipStrong: "Open sheet",
        tipAfter: "to compare costs and performance for each one.",
        executionNote:
          "Amounts reflect the calculated whole shares. Remaining money is included in cash.",
        weight: "Weight",
        weightHelp: "Weight is the share of total capital. The total includes cash.",
        weightUnavailable: "Weight unavailable: portfolio amounts are incomplete or inconsistent with the total capital.",
        residualCash: "Remaining cash",
        residualCashHelp: "Cash left after calculating whole shares.",
        totalWeight: "Total",
        columns: {
          name: "Name",
          composition: "Composition",
          need: "Need",
          investedAmount: "Amount",
        },
        tags: {
          corporate: "Corporate",
          inflation: "Inflation",
        },
        openSheet: "Open sheet",
        fallbackName: "Instrument",
      },
      performance: {
        title: "Portfolio performance",
        subtitle: "Real value of the saved quantities.",
        base: "Base",
        coverage: "Coverage",
        updated: "Updated",
        created: "Created",
        loading: "Loading performance...",
        unavailable: "Performance unavailable.",
        metrics: {
          invested: "Invested capital",
          current: "Current value",
          totalReturn: "Total return",
        },
        growthTitle: "Growth over time",
        growthSubtitle: "Range, coverage and main contributors.",
        detailTitle: "Instrument detail",
        detailSubtitle: "Prices, currency and return of each asset.",
        pacPlan: {
          title: "Accumulation plan",
          periodicContribution: "Periodic contribution",
          edit: "Edit in profile",
          frequency: {
            monthly: "month",
            quarterly: "quarter",
            yearly: "year",
          },
        },
      },
      actions: {
        advancedTitle: "Advanced tools",
        advancedBody: "Extra features to review or explore the proposal.",
        printTitle: "Share the proposal",
        printBody:
          "Create a complete PDF on UNMATT letterhead with every proposal section included in full.",
        printAction: "Create proposal PDF",
        rebalance: "Rebalance",
        rebalanceBody: "Realign an already saved portfolio.",
        contribution: "Invest new cash",
        contributionBody:
          "Allocate a new contribution toward target weights without selling.",
        rebalanceAvailabilityBody:
          "Available immediately. For recent portfolios we suggest when to wait; each generated proposal remains available for 30 days.",
        adapt: "Modify portfolio",
        adaptBody:
          "Modify instruments and amounts, invest new cash or prepare a guided variant.",
        analysis: "Diagnosis",
        analysisBody: "Read risks and points to monitor.",
        diagnosisAvailabilityBody:
          "Available immediately. A generated diagnosis remains available for 30 days.",
        savedState: "Already available",
        diagnosisSavedTitle: "Saved diagnosis",
        diagnosisSavedBody:
          "Open the latest analysis. New generation available in {days} days.",
        rebalanceSavedTitle: "Saved rebalance",
        rebalanceSavedBody:
          "Open the latest proposal. New calculation available in {days} days.",
        cachedResult: "Saved result",
        openSaved: "Open",
        daysRemaining: "In {days}d",
        cachedTooltip:
          "The portfolio has not changed: we open the latest saved result. A new run becomes available after the cooldown or when you modify the portfolio.",
        premiumBadge: "Premium",
        lockedTitle: "Available with Premium",
        warningTitle: "Important",
        warningBody:
          "past returns do not guarantee future results. This proposal is built around your preferences and the current context, but it is not financial advice. Unmatt does not execute anything automatically: every action requires your confirmation.",
        resetConfirm: "Do you confirm you want to delete this portfolio?",
        resetConfirmMultiple: "Do you confirm you want to delete this portfolio?",
        resetCancel: "Cancel",
        resetProceed: "Continue",
        resetDeleting: "Deleting portfolio...",
        resetCurrent: "Delete this portfolio",
        reset: "Delete portfolio",
      },
      analysis: {
        intro:
          "Choose a view to read exposures, concentrations and trade-offs without losing portfolio context.",
        tabs: {
          allocation: "Allocation",
          risk: "Risk",
          drivers: "Drivers",
          complete: "Complete",
        },
        allocationTabs: {
          type: "Type",
          currency: "Currencies",
        },
        assetLabels: {
          Equities: "Equities",
          Bonds: "Bonds",
          Commodities: "Commodities",
          Crypto: "Crypto",
          Cash: "Money market",
        },
        riskLabels: {
          Low: "Low",
          Medium: "Medium",
          High: "High",
        },
        dataSources: {
          title: "Composition recovered from an alternative record",
          body: "We use data for the same ETF because its current record is incomplete. Composition may be partial or dated; prices still use the current listing.",
          recordUpdated: "Provider record updated",
          dateUnavailable: "date unavailable",
          dateHelp: "This is the provider record date; it does not confirm when every holding was updated.",
        },
        common: {
          updating: "Updating...",
          mapped: "Mapped holdings",
          read: "Read holdings",
          unavailable: "unavailable",
          coverageWeights: "Valid weight coverage",
          noData: "Data unavailable.",
          base: "base",
          riskSnapshot: "Risk snapshot",
          weight: "Weight",
          holdings: "Holdings",
          share: "Share",
          bucket: "Bucket",
          instrument: "Instrument",
          openSheet: "Open sheet",
        },
        assetType: {
          title: "Asset class mix",
          tooltip:
            "Shows how the portfolio's total weight is split across equities, bonds, commodities and cash. If one slice is 60%, roughly 60% of the portfolio is exposed to that asset class. It helps read portfolio structure, not forecast short-term returns.",
          center: "Allocation",
          ariaLabel: "Asset allocation pie chart",
        },
        riskAllocation: {
          title: "Risk bucket mix",
          tooltip:
            "Groups instruments by historical volatility, meaning how much prices have tended to move over time. A larger High bucket means a wider portion of the portfolio has shown larger swings. It measures price variability, not probability of loss.",
          description:
            "Distribution by risk bucket calculated from annualized per-asset volatility.",
          center: "Risk",
          unavailable: "Volatility data unavailable.",
          ariaLabel: "Risk allocation pie chart",
        },
        currency: {
          title: "FX exposure map",
          tooltip:
            "Shows which currencies the portfolio instruments are exposed to. If USD or another non-base currency has a large weight, FX movements can matter in addition to asset performance. These percentages describe currency exposure, not cash balances.",
          descriptionBefore:
            "Currency exposure calculated from holdings (instrument currency). Base currency:",
          currency: "Currency",
          base: "Base",
          ariaLabel: "Currency exposure pie chart",
        },
        investmentFactors: {
          title: "Factor style",
          subtitle: "Indicative reading of the portfolio style",
          tooltip:
            "Shows the portfolio style mix through five common factors. Growth indicates exposure to companies valued for higher expected growth, Value to cheaper or more mature companies, Quality to stronger balance sheets and more stable earnings, Small Cap to smaller companies, and Income to dividend or coupon-oriented exposure. Each percentage describes a style weight, not a forecast or score.",
          coverage: "Factor coverage",
          breakdown: "Factor breakdown",
          unavailable: "Factors are unavailable right now.",
          ariaLabel: "Investment factors pie chart",
          factorLabels: {
            growth: "Growth",
            value: "Value",
            quality: "Quality",
            smallCap: "Small Cap",
            income: "Income",
          },
        },
        macro: {
          title: "Macro sensitivity",
          subtitle: "Indicative reading of exposure to market cycles",
          tooltip:
            "Summarizes whether the portfolio tends to behave more cyclically or defensively. Cyclical assets usually benefit more from economic growth and risk-on markets; Defensive assets usually hold up better in weaker growth or risk-off phases. These percentages describe sensitivity, not guaranteed performance in any scenario.",
          coverage: "Macro coverage",
          breakdown: "Macro breakdown",
          unavailable: "Macroeconomic exposure is unavailable right now.",
          fallbackError: "Macroeconomic analysis unavailable.",
          ariaLabel: "Macroeconomic exposure pie chart",
        },
        sector: {
          title: "Sector Allocation",
          tooltip:
            "Shows which economic sectors drive the portfolio, for example Technology, Financials or Health Care. If one sector weighs much more than the others, the portfolio may be more sensitive to that sector's earnings cycle, regulation or valuations. It helps identify concentrations even when spread across multiple funds.",
          coverage: "Sector coverage (valid holdings)",
          breakdown: "Sector distribution",
          unavailable: "Sector distribution is not available yet.",
          fallbackError: "Failed to compute sector allocation.",
        },
        xray: {
          title: "Portfolio X-Ray",
          subtitle: "What you really own through ETFs and stocks",
          tooltip:
            "Looks through equity ETFs and combines their constituents with stocks held directly. Exposures and overlaps are estimates based on available compositions and may be partial.",
          coverage: "Equity component coverage",
          coverageNote:
            "Coverage shows how much of the equity component is represented by the available constituents.",
          calculated: "Calculated on",
          etfsAnalyzed: "ETFs analyzed",
          directStocks: "direct stocks",
          companies: "Top effective exposures",
          company: "Company",
          direct: "Direct",
          throughEtfs: "Through ETFs",
          total: "Total",
          concentration: "Hidden concentration",
          top5: "Top 5 companies",
          top10: "Top 10 companies",
          overlap: "ETF overlap",
          overlapEstimate: "Estimated overlap",
          sharedCompanies: "shared companies",
          partialData:
            "Estimate based on available constituents: uncovered values are not inferred.",
          noCompanies:
            "There are not enough company holdings available. X-Ray mainly applies to stocks and equity ETFs.",
          noOverlap: "No detectable overlap among the analyzed equity ETFs.",
          fallbackError: "Failed to compute Portfolio X-Ray.",
        },
        geography: {
          title: "Geographic map",
          tooltip:
            "Shows the regions to which the portfolio is economically exposed. If North America or Europe has a high weight, performance will be more linked to those markets and economies. This is a look-through exposure of the underlying holdings, not the ETF listing country.",
          coverage: "Geographic coverage",
          areaBreakdown: "Area breakdown",
          areaUnavailable: "Area breakdown is not available yet.",
          topRegions: "Top regions",
          region: "Region",
          regionsUnavailable: "Top regions are not available yet.",
          fallbackError: "Failed to compute geographic allocation.",
        },
        liquidity: {
          title: "Trading liquidity",
          tooltip:
            "Estimates how easy it is to buy or sell the instruments using price and average trading volume. Higher liquidity usually implies tighter spreads and easier execution; lower liquidity may mean wider spreads or slower exits. These values describe tradability, not investment quality or expected return.",
          coverage: "Liquidity coverage",
          buckets: "Liquidity buckets",
          bucketUnavailable: "Liquidity buckets are not available yet.",
          perInstrument: "Liquidity by instrument",
          averageDailyTurnover: "Average daily turnover",
          perInstrumentUnavailable:
            "Liquidity by instrument is not available yet.",
          instrumentsSuffix: "instruments",
          fallbackError: "Failed to compute liquidity analysis.",
        },
        volatility: {
          title: "Volatility (1Y)",
          subtitlePrefix: "Rolling",
          subtitleJoin: " days · annualized",
          tooltip:
            "Measures how much the portfolio and individual instruments have historically moved up and down. Higher volatility indicates typically wider swings over time, so the path may feel less stable. It reflects the intensity of past movements, not expected return and not a guarantee of future losses.",
          portfolioVolatility: "Portfolio volatility",
          profile: "profile",
          perInstrument: "Volatility by instrument",
          volAnn: "Vol (ann)",
          unavailableByInstrument:
            "Instrument volatility data is not available yet.",
          diag: "Portfolio (diag)",
          skipped: "Instruments excluded from the calculation",
          mostVolatile: "Most volatile instruments",
          threshold: "Threshold",
          thresholdDescription:
            "Shows instruments with annualized volatility above the threshold.",
          noHighVolatility: "No asset above the threshold of",
          fallbackError: "Failed to compute proposal volatility.",
          bands: {
            low: "Low volatility",
            normal: "Normal volatility",
            high: "High volatility",
            very_high: "Very high volatility",
          },
        },
      },
      assistant: {
        quickQuestions: [
          "What does this portfolio contain?",
          "How much risk am I taking?",
          "How should I read currency exposure?",
          "What are the strengths?",
          "What should I monitor?",
        ],
        initial:
          "I can help you read this proposal. I answer on structure, risk, currencies, holdings and points to monitor. For a second human reading, use Expert.",
        placeholder:
          "Example: how much risk am I taking? or: what does this portfolio contain?",
        fallback:
          "I can only help you read this proposal. If you want a human review, open Expert.",
        network:
          "I cannot answer right now. If you need a second reading, open Expert.",
        title: "Ask about the proposal",
        subtitle:
          "Guided and controlled answers. For a human review, use Expert.",
        close: "Close chat",
        assistantLabel: "Guided reading",
        userLabel: "You",
        academy: "Go to Academy",
        loading: "Preparing an answer about your proposal...",
        hint:
          "Max 180 characters. Topic: structure, risk, currencies, holdings, things to monitor.",
        ask: "Send",
        contactAdvisor: "Request human review",
        collapsed: "Assistant",
      },
      chartTooltip: {
        ariaLabel: "Chart explanation",
      },
      drawer: {
        detailTitle: "Instrument detail",
        close: "Close",
        isin: "ISIN",
        ticker: "Ticker",
        loading: "Loading asset data...",
        accumulation: "Accumulating",
        distribution: "Distribution",
        range: "Range",
        beta: "Beta",
        marketCap: "Market cap",
        lastDividend: "Last dividend",
        dividendYield: "Dividend yield",
        earningsPerShare: "Earnings per share",
        peRatio: "Price/earnings ratio",
        profitMargin: "Profit margin",
        returnOnEquity: "Return on equity",
        movingAverage50: "50-day moving average",
        movingAverage200: "200-day moving average",
        fundAssets: "Fund assets",
        distributionYield: "Distribution yield",
        launchDate: "Launch date",
        issuer: "Issuer",
        benchmark: "Benchmark",
        distributionFrequency: "Distribution frequency",
        domicile: "Domicile",
        ongoingCharge: "Ongoing charge",
        holdingsCount: "Holdings count",
        fundCategory: "Fund category",
        minMax52: "52-week min/max",
        description: "Description",
        categories: "Categories",
        profileTitle: "Asset profile",
        identifiersTitle: "Identifiers",
        factsTitle: "Facts",
        classificationTitle: "Classification",
        locationTitle: "Location & contact",
        companyName: "Company name",
        symbol: "Symbol",
        currency: "Currency",
        distributionPolicy: "Distribution policy",
        exchangeCode: "Exchange code",
        exchangeFullName: "Exchange full name",
        exchange: "Exchange",
        volume: "Volume",
        employees: "Employees",
        sector: "Sector",
        industry: "Industry",
        country: "Country",
        isEtf: "Is ETF",
        isAdr: "Is ADR",
        isFund: "Is Fund",
        activelyTrading: "Actively trading",
        address: "Address",
        city: "City",
        state: "State",
        zip: "ZIP",
        fullAddress: "Full address",
        phone: "Phone",
        website: "Website",
        profileUnavailable: "Could not load asset details.",
        priceTrend: "Price trend",
        priceTrendFallback: "Instrument price trend",
        asOf: "as of",
        points: "points",
        lastClose: "Last close",
        periodPerformance: "Range performance",
        periodPerformanceFrom: "from",
        periodPerformanceTo: "to",
        chartUnavailable: "Chart unavailable",
        whyTitle: "Why it is in your portfolio",
        need: "Need",
        coherentFallback: "Instrument consistent with the plan.",
        amount: "Amount",
        yes: "yes",
        no: "no",
      },
    },
    portfolioImport: {
      page: {
        eyebrow: "Import existing portfolio",
        title: "Choose how you want to import it",
        intro:
          "Upload a broker statement or enter ISINs manually: review the data first, then create the portfolio.",
        fileTitle: "Generic file",
        fileHelper:
          "Upload one CSV, TXT, PDF or up to 5 screenshots: we extract ISINs, amounts and currencies and let you review everything.",
        csvTitle: "Broker CSV",
        csvHelper:
          "File import is not active yet. Soon you will be able to upload a broker CSV export.",
        pdfTitle: "Broker PDF",
        pdfHelper:
          "File import is not active yet. Soon you will be able to upload a broker PDF.",
        manualTitle: "ISIN by ISIN",
        manualHelper:
          "Enter one position at a time when you already have ISIN, amount and currency.",
        comingSoon: "Coming soon",
      },
      fileForm: {
        loaderTitle: "Reading your portfolio",
        loaderSubtitle:
          "I extract ISINs, amounts and currencies. You will be able to correct every row before continuing.",
        dashboard: "Go to Dashboard",
        eyebrow: "Smart upload",
        intro:
          "The file does not need to be perfect: it just needs to contain the portfolio positions.",
        baseCurrency: "Base currency",
        uploadLabel: "Portfolio file or screenshots",
        uploadHint:
          "One CSV, TXT or PDF, or up to 5 PNG/JPG screenshots. 8 MB combined limit. Scanned PDFs and images are read with AI.",
        extract: "Extract positions",
        extracting: "Extracting...",
        selectedFile: "Selected file",
        selectedFiles: "Selected files",
        removeFile: "Remove",
        extractedTitle: "Extracted positions",
        extractedTotal: "Extracted total",
        extractedFallback:
          "I extracted the readable positions from the file. Check ISIN, amount and currency before analysis.",
        reviewEyebrow: "Extraction review",
        reviewIntro:
          "Check the rows read from the file. You can correct ISINs, amounts and currency before analyzing the portfolio.",
        warningsTitle: "Needs review",
        model: "Model",
        lowConfidence: "Review this reading.",
        errors: {
          noFile: "Choose a file to import.",
          tooManyScreenshots: "You can upload up to 5 screenshots.",
          mixedFiles:
            "Upload one CSV, TXT or PDF, or select only PNG/JPG screenshots.",
          filesTooLarge: "The selected files exceed the combined 8 MB limit.",
          noHoldings:
            "I could not find positions with ISINs in the file. Try another statement or enter them manually.",
          invalidResponse: "Invalid response.",
          extractFailed: "I could not read the file.",
          network: "Connection unavailable. Try again in a moment.",
        },
      },
      form: {
        loaderTitle: "Analyzing imported portfolio",
        loaderSubtitle:
          "I retrieve instrument data and prepare an initial review of the imported portfolio.",
        dashboard: "Go to Dashboard",
        eyebrow: "Manual positions",
        intro:
          "Enter one row for each position you want us to read: ISIN, amount and currency. We analyze the existing portfolio and propose an improved version starting from what you already have.",
        baseCurrency: "Base currency",
        isinInvalid: "Invalid ISIN. Check format and final check digit.",
        instrumentLabel: "Instrument",
        amountLabel: "Amount",
        amountPlaceholder: "1000",
        amountInvalid: "Invalid amount. Use a positive number.",
        currencyLabel: "Currency",
        currencyInvalid: "Invalid currency. Use a 3-letter code.",
        remove: "Remove",
        addRow: "Add position",
        analyze: "Analyze portfolio",
        analyzing: "Analyzing...",
        back: "Back to portfolio",
        errors: {
          empty: "Enter at least one complete position with ISIN, amount and currency.",
          partial:
            "Check incomplete or invalid rows: each position needs a valid ISIN, positive amount and currency.",
          minimumAmount:
            "To analyze the portfolio, enter at least {amount}. Below that, we cannot build a reliable reading.",
          invalidResponse: "Invalid response.",
          analyzeFailed: "I could not analyze the portfolio.",
          network: "Connection unavailable. Try again in a moment.",
        },
      },
      review: {
        defaults: {
          summary:
            "We read the imported portfolio and prepared an initial improvement direction.",
          headline:
            "Initial reading ready: let's see what holds up and where the portfolio is more exposed.",
          position: "Position",
          readableBase:
            "The structure is simple and makes the weight of each position easy to see.",
          readablePortfolio:
            "The portfolio already contains useful elements, so the weights can be reviewed without starting again from zero.",
          missingStable:
            "Check whether the limited bond-and-cash allocation is intentional.",
          missingBalance:
            "Check whether the weights of the different categories match the intended outcome.",
          firstMoveConcentration:
            "Review the weight of the largest positions and check whether it is intentional.",
          firstMoveCore:
            "Review the weights and check that each category has a clear role.",
          proposalIntro:
            "If you want, from here we can build a more ordered proposal consistent with this starting base.",
          proposalIntroPrefix:
            "If you want, from here we can build a proposal to",
          listAnd: "and",
          strengthsFallback:
            "The portfolio shows at least a readable and coherent base to start from, even if the full picture can still be improved.",
          weaknessesFallback:
            "No strong critical points emerged: the portfolio looks readable, while still improvable based on risk and diversification.",
        },
        severity: {
          high: "Critical",
          medium: "Medium",
          low: "Stable",
          info: "Information",
        },
        reading: {
          verify: "Reading to verify",
          reliable: "Reliable reading",
          complete: "Complete reading",
          verifyNote:
            "Some instruments were not read completely: interpret the signals below with more caution.",
          reliableOne:
            "One position was classified using market data: its imported amount and weight were not changed.",
          reliableMany:
            "positions were classified using market data: imported amounts and weights were not changed.",
          completeNote: "All positions were read coherently.",
        },
        signals: {
          concentration: "Weight of the largest positions",
          concentrationNote: "Weight of imported positions",
          firstPosition: "Largest position",
          firstThree: "top 3",
          defensive: "Bonds and cash",
          defensiveBreakdown: "Bonds {bonds} · Cash {cash}",
          currencyRisk: "Instruments quoted in other currencies",
          currencyLow: "0%",
          foreignQuotedNote:
            "Main quote currency: {currency}. Quote currency does not necessarily equal actual currency risk relative to {baseCurrency}.",
          baseQuotedNote:
            "The instruments are quoted in the {baseCurrency} base currency.",
        },
        focus: {
          concentration: "reduce dependence on a few positions",
          stability: "review the bond-and-cash allocation",
          currency: "review instruments quoted outside the base currency",
        },
        empty: {
          eyebrow: "Import portfolio",
          title: "No reading available",
          body:
            "First complete the portfolio import: here we will show an initial reading that is useful even if you do not immediately continue with the proposal.",
          back: "Back to import",
        },
        loader: {
          proposalTitle: "Creating the proposal",
          proposalSubtitle:
            "I start from the imported review, generate the complete proposal and save it in the standard portfolio.",
          importTitle: "Importing the portfolio",
          importSubtitle:
            "I check prices, currencies and quantities, then save the positions exactly as imported.",
          allEquityTitle: "Creating the 100% equity version",
          allEquitySubtitle:
            "I start from the imported portfolio and generate a new proposal with a strategic target of 100% equities.",
          dashboard: "Go to Dashboard",
        },
        page: {
          eyebrow: "Import portfolio",
          title: "We read your portfolio",
          intro:
            "Here you will find a simple reading of the imported structure. Your profile, objective and other constraints are applied only if you ask us to generate a new proposal.",
          updatedAt: "Reading updated at",
          initialJudgment: "At a glance",
          importedPortfolio: "Imported portfolio",
          baseCurrency: "Base currency",
          readPositions: "Read positions",
          importedTotal: "Imported total",
          initialReading: "Portfolio reading",
          operationalSummary: "Main points",
          operationalIntro:
            "If you stopped here, these are the three most useful messages to take away.",
          strengths: "What works",
          weaknesses: "What to review",
          topPositions: "Top positions read",
          importedPositions: "Imported positions",
          importedPositionsIntro:
            "We list every row so you can check ISINs, amounts and currencies before continuing.",
          excludedPositions: "Ignored positions",
          excludedPositionsIntro:
            "These rows were not included because the ISIN is invalid or the instrument is unavailable in our systems. You can continue with the other positions.",
          weight: "Weight",
          continueTitle: "If you want to continue",
          continueBody:
            "You can save the portfolio as it is, or ask Unmatt to propose a more ordered version.",
          importAsIsTitle: "Import as is",
          importAsIsBody:
            "We save the ISINs, amounts and weights read from the import, without rebalancing. First we check that market data is available.",
          importAsIsWholeShareBlocked:
            "Some rows cannot buy even one whole share:",
          importAsIsWholeShareMinimum:
            "{instrument}: about {amount} needed",
          importAsIs: "Import without changes",
          improveTitle: "Generate a new version",
          improveBody:
            "We use the imported portfolio as the base and generate a more balanced proposal aligned with your risk profile. Some positions may be replaced or excluded and will be identified in the proposal.",
          improveWholeShareHint:
            "Here Unmatt can replace or reduce instruments that are too expensive for this amount.",
          improve: "Unmatt's proposal",
          allEquityTitle: "Or choose 100% equities",
          allEquityBody:
            "We generate a new all-equity proposal independently of your profile and the imported information. The original portfolio is not saved as is.",
          allEquityAction: "Choose 100% equities",
          allEquityModalEyebrow: "Explicit confirmation",
          allEquityModalTitle: "Confirm the new 100% equity version?",
          allEquityModalBody:
            "Your investor profile will not change. The new proposal will have a strategic target of 100% equities, with no bonds, commodities or strategic cash, even if the imported portfolio or your needs suggest a more defensive approach. Its value may fluctuate significantly and incur substantial losses; any residual cash may result only from whole-share execution.",
          allEquityCancel: "Cancel",
          allEquityConfirm: "Confirm 100% equities",
          back: "Back",
          continue: "Continue with proposal",
        },
        setup: {
          eyebrow: "New proposal · Portfolio settings",
          title: "Purpose and time horizon of this portfolio",
          body: "Tell us what this capital is for and how long you expect to invest it. These answers concern the portfolio and are separate from your investor risk questionnaire.",
          selectedMode: "Selected proposal",
          allEquityMode: "100% equities",
          allEquityPending: "After these questions, we will ask you to confirm the 100% equity choice. Generation will start only after the final confirmation.",
          proposalPending: "Continue will generate Unmatt's proposal using these settings and your investor profile.",
          back: "Back",
          continue: "Continue",
          loadingProfile: "Checking your investor profile…",
          profileMissing: "A completed investor risk questionnaire is required to generate the proposal. This portfolio's answers will be kept when you return here.",
          questionnaire: "Complete questionnaire",
          profileError: "Could not check your investor profile. Please retry before continuing.",
          retry: "Retry",
          changedContext: "Updated details are required to proceed. Review your answers and continue to generate a new proposal.",
          storageFailed: "Could not keep your answers. Please retry without closing this page.",
        },
        verification: {
          instrument: "Instrument",
          status: "Check",
          verified: "Recognized",
          partial: "Recognized",
          fileOnly: "Review",
          fileSource: "From file",
          excluded: "Excluded",
          excludedReason: "ISIN unavailable in our systems.",
          universe: "Universe",
          profile: "Profile",
          fx: "FX",
          noProvider: "Check",
        },
        operational: {
          preserve: "What already works",
          missing: "What to review",
          firstMove: "A possible first step",
        },
        errors: {
          createFailed: "I could not create the proposal.",
          importFailed: "I could not import the portfolio.",
          allEquityFailed:
            "We could not record your confirmation for the new 100% equity version. Confirm the choice again.",
          portfolioLimitReached:
            "You already have 2 saved portfolios. Delete one before creating another.",
          incompleteMarketData:
            "I cannot create the proposal until some imported positions are recognized or priceable. Check the flagged rows and try again.",
          incompleteImportMarketData:
            "I cannot import the portfolio until some positions are recognized or priceable. Check the flagged rows and try again.",
          amountTooLow:
            "Amount too low to save this portfolio with whole shares.",
          asImportedWholeShareUnavailable:
            "Some positions cannot be bought with whole shares using the entered amount. Increase the amounts or use Improve with Unmatt.",
          minimumImportAmount:
            "To continue, enter at least {amount}. With lower amounts we cannot reliably save or improve the portfolio.",
          executableUniverseTooSmall:
            "With this amount we cannot find enough buyable alternatives to improve the portfolio. Increase the capital or import only the buyable positions.",
          network: "Connection unavailable. Try again in a moment.",
        },
      },
    },
    portfolioRebalance: {
      noAction: {
        summary:
          "Portfolio already aligned with profile and current context. No structural rebalance is needed now.",
        body:
          "No structural issues emerged: keep the current setup and continue periodic monitoring.",
        title: "Rebalance outcome",
        direction:
          "No structural rebalance is needed now. Keep monitoring and run a new rebalance later if market context or your profile changes.",
      },
      loader: {
        suggestTitle: "Preparing the rebalance suggestion",
        suggestSubtitle:
          "I am analyzing current structure, concentration and macro context.",
        savedTitle: "Loading the saved rebalance",
        savedSubtitle:
          "Opening the latest proposal that is still available.",
        applyTitle: "Applying the rebalance",
        applySubtitle:
          "I am updating the portfolio with the confirmed proposal.",
        backToProposal: "Back to proposal",
      },
      confirm: {
        title: "Start rebalance analysis?",
        body:
          "We will analyze the current portfolio and propose small adjustments consistent with your investor profile and macro context. No change is applied without a second confirmation.",
        cancel: "Cancel",
        start: "Confirm and start",
      },
      recentPortfolio: {
        title: "Your portfolio is still recent",
        body:
          "It is generally preferable to wait until {date} before rebalancing it, to avoid premature changes.",
        back: "Back to portfolio",
        continue: "Continue anyway",
      },
      cache: {
        saved: "Saved proposal",
        tooltip: "New analysis available from",
      },
      page: {
        eyebrow: "Rebalancing",
        title: "Rebalance suggestion",
        intro:
          "Rebalancing keeps the portfolio aligned with your profile over time: same direction, updated weights. First you start the analysis, then you confirm any changes.",
        explainerTitle: "What rebalancing means",
        explainerBody:
          "Over time, portfolio weights drift. This analysis proposes adjustments to bring the mix back in line with risk, horizon and macro context, without automatically changing your proposal.",
        initialReading: "Initial reading",
        monitorTitle: "Points to monitor",
        maintenanceTitle: "Proposal fine-tuning",
        maintenanceBody:
          "No structural issues emerged: the proposal only introduces small alignment adjustments.",
        monitorBody:
          "No strong critical points emerged: the suggestion mainly aims to better align structure and macro context.",
        proposedDirection: "Proposed direction",
        baseCurrency: "Base currency",
        positions: "Positions",
        total: "Total",
        close: "Close",
        confirmRebalance: "Confirm rebalance",
        startAnalysis: "Start analysis",
      },
      errors: {
        suggestFailed: "I could not generate the rebalance suggestion.",
        applyFailed: "I could not apply the rebalance.",
        amountTooLow:
          "Amount too low to apply this proposal with whole shares.",
        network: "Connection unavailable. Try again in a moment.",
        generic: "Error while generating the rebalance suggestion.",
      },
      defaults: {
        summary:
          "We read the current portfolio and prepared a rebalance proposal.",
      },
    },
    portfolioContribution: {
      page: {
        eyebrow: "New contribution",
        title: "Invest new cash",
        intro:
          "Allocate a new contribution across existing positions to move the portfolio closer to its target weights, without selling.",
        back: "Back to proposal",
      },
      form: {
        title: "How much do you want to invest?",
        body:
          "Enter the available amount. The calculation uses current position values and does not change the portfolio.",
        amount: "New cash",
        submit: "Calculate allocation",
        loading: "Calculating allocation...",
      },
      result: {
        eyebrow: "Allocation plan",
        title: "Where to direct the new contribution",
        currentValue: "Current value",
        projectedValue: "Value after contribution",
        driftBefore: "Drift before",
        driftAfter: "Drift after",
        outcome: "Contribution outcome",
        almostAligned: "Nearly aligned",
        driftReducedBy: "Drift reduced by {value} pp",
        driftUnchanged: "Drift unchanged",
        instrument: "Instrument",
        current: "Current weight",
        target: "Target",
        after: "Estimated weight",
        valueChange: "Amount before / after",
        contribution: "New contribution",
        overweight: "Already above target",
        reducesGap: "Reduces target gap",
        noAllocation: "No contribution needed",
        unallocated: "Unallocated amount",
        asOf: "Values updated on {date}",
        note:
          "Indicative plan in the base currency. It does not execute trades and does not include whole shares, fees, spreads or broker availability.",
      },
      apply: {
        eyebrow: "Update portfolio",
        title: "Turn the plan into a real change",
        body:
          "We first prepare the change by checking prices and whole shares. You can then apply it without selling positions or using a guided modification.",
        prepare: "Prepare change",
        preparing: "Checking the change...",
        confirm: "Apply contribution",
        applying: "Applying contribution...",
        manual: "Modify manually",
      },
      errors: {
        invalidAmount: "Enter an amount greater than zero.",
        incomplete:
          "We cannot calculate a reliable plan because the current value of one or more positions is unavailable.",
        unavailable: "The plan is currently unavailable. Try again shortly.",
        portfolioMissing: "Portfolio unavailable.",
        noChanges: "The plan does not require any position changes.",
        amountTooLow:
          "The amount is too low to apply the plan with whole shares.",
        prepareFailed: "The change could not be prepared. Try again shortly.",
        applyFailed: "The contribution could not be applied. Try again shortly.",
      },
    },
    portfolioAnalysis: {
      heroEyebrow: "Deep analysis",
      title: "Portfolio diagnosis",
      subtitle:
        "A compact read of the signals that matter most: resilience, key fragilities and rate sensitivity.",
      heroNote: "Focus on risk, rates and priority moves.",
      heroKicker: "Risk intelligence layer",
      currentFocus: "Current focus",
      refreshHint:
        "Regenerate both analysis engines using the current saved portfolio.",
      savedLoadingTitle: "Loading the saved diagnosis",
      savedLoadingBody:
        "Opening the latest diagnosis that is still available.",
      cachedLabel: "Saved diagnosis from",
      cachedTooltip: "New diagnosis available from",
      confirm: {
        eyebrow: "Portfolio diagnosis",
        title: "Generate a new diagnosis?",
        body:
          "The diagnosis uses one of the available periodic runs and remains available for 30 days. You can generate a new one when it expires or after changing the portfolio.",
        cancel: "Not now",
        start: "Generate diagnosis",
      },
      ratePressureMap: "Rates & sensitivity",
      expectedShortfall: "Expected shortfall",
      expectedShortfallHint: "Average loss expected in the worst scenarios",
      equityCrash: "Equity crash",
      equityCrashHint: "Estimated portfolio hit in an equity shock",
      fxShock: "FX shock 5%",
      fxShockHint: "Estimated hit from a strong FX move",
      scoreSignal: "Score signal",
      stressSignal: "Stress signal",
      pressureGuide:
        "Visual readout of the areas most sensitive to the rate cycle.",
      lowBand: "Low",
      midBand: "Mid",
      highBand: "High",
      premiumLocked: "Analysis is available with Premium.",
      premiumExplain:
        "This page unlocks together with advanced rebalancing. You will find it here once Premium is active.",
      backToProposal: "Back to proposal",
      backToProposalShort: "Back to proposal",
      refresh: "Refresh analysis",
      loadingTitle: "We are generating your portfolio analysis",
      loadingBody:
        "We are combining qualitative signals, quantitative analysis and rate scenarios, so this may take a few extra seconds.",
      errorTitle: "Error while loading the analysis",
      errors: {
        insightsFailed: "Unable to load portfolio insights.",
        ratesFailed: "Unable to load the interest-rate analysis.",
        loadFailed: "Unable to load analysis.",
      },
      overview: "Overall assessment",
      confidence: "Confidence",
      executiveBrief: "Diagnosis at a glance",
      scoreOverview: "Portfolio resilience",
      supportingSignals: "Key indicators",
      portfolioSummary: "Strengths and points to watch",
      portfolioStrengths: "Strengths",
      portfolioWatchpoints: "Points to watch",
      decisionPulse: "At a glance",
      detailsTab: "Details",
      quantScore: "Quantitative resilience",
      qualScore: "Construction quality",
      quantScoreHint:
        "How the portfolio responds to volatility, concentration and currency movements.",
      qualScoreHint:
        "How balanced and coherent the portfolio structure is across scenarios.",
      quantScoreBadge: "Portfolio data",
      qualScoreBadge: "Construction quality",
      quantSummary: "Quantitative summary",
      qualSummary: "Qualitative summary",
      primaryStrength: "Key strength",
      primaryRisk: "Key risk",
      nextMove: "Immediate priority",
      fullAssessment: "Overall assessment",
      topActions: "Priority actions",
      riskFlags: "What to watch",
      scenarioFrame: "Scenarios",
      rateSnapshot: "Rate snapshot",
      currentExposure: "Current exposure",
      volatilitySignal: "Volatility signal",
      strategicAdvice: "Strategic advice",
      detailedView: "Analysis details",
      detailedViewHint:
        "Open a section when you want to inspect the data behind the diagnosis.",
      correlation: "Correlation matrix",
      drawdown: "Drawdown & tail risk",
      rateSensitivity: "Interest rate sensitivity",
      concentration: "Portfolio concentration",
      monteCarlo: "Monte Carlo simulation",
      beta: "Beta & market sensitivity",
      blackSwan: "Black swan impact",
      currencyRisk: "Currency exposure & risks",
      ratesTitle: "Interest rate analysis",
      ratesImpact: "Impact by asset class",
      ratesWarnings: "Country-specific warnings",
      ratesRecommendations: "Strategic recommendations on rates",
      fullRecommendations: "Full recommendations",
      fullDefensive: "Full defensive strategies",
      finalConsiderations: "Final considerations",
      technicalNotes: "Technical notes",
      benchmarkDeviation: "Deviation from benchmark",
      mitigation: "Mitigation strategies",
      riskFlag: "Risk flag",
      scoreWeak: "Fragile",
      scoreBalanced: "Balanced",
      scoreStrong: "Strong",
      currencyColumn: "Currency",
      empty: "No data available.",
      detailLabels: {
        summary: "Summary",
        region: "Region",
        country: "Country",
        comment: "Assessment",
        warning: "Point to watch",
        recommendations: "Recommendations",
        country_specific_warnings: "Areas to watch",
        asset_class_impact: "Impact by asset class",
        impact_level: "Impact level",
        mitigation_tips: "Possible actions",
        benchmark_deviation: "Benchmark deviation",
        risk_warning: "Risk signal",
        key_strengths: "Strengths",
        key_weaknesses: "Points to watch",
        limitations: "Analysis limits",
        notes: "Notes",
      },
    },
    portfolioCreate: {
      topbar: {
        dashboard: "Dashboard",
      },
      phases: {
        profile: "Investor profile",
        portfolio: "Portfolio",
      },
      stepperLabels: {
        "1": "Capacity",
        "2": "Experience",
        "3": "Tolerance",
        "4": "Default",
        "5": "Confirm",
        "7": "Type",
        "8": "Purpose",
        "9": "Time",
        "10": "Risk",
        "11": "Prefs",
        "12": "Generate",
      },
      steps: {
        "1": {
          label: "Goal",
          eyebrow: "Profile · 1 of 6 - Goal",
          title: "Goal",
          sub: "Understand what you need from the portfolio, not what to buy.",
        },
        "2": {
          label: "Horizon",
          eyebrow: "Profile · 2 of 6 - Time horizon",
          title: "Time horizon",
          sub: "How long you can leave the money invested without touching it.",
        },
        "3": {
          label: "Risk",
          eyebrow: "Profile · 3 of 6 - Risk",
          title: "Risk",
          sub: "How you react to temporary drops and how much they really affect you.",
        },
        "4": {
          label: "Plan",
          eyebrow: "Profile · 4 of 6 - Financial plan",
          title: "Financial plan",
          sub: "Financial capacity, liquidity needs and date-related constraints.",
        },
        "5": {
          label: "Extra",
          eyebrow: "Profile · 5 of 6 - Extra",
          title: "Extra - experience and currency",
          sub:
            "Only used to calibrate explanations and detail level. You can skip this step.",
        },
        "6": {
          label: "Review",
          eyebrow: "Profile · 6 of 6 - Review",
          title: "Profile review",
          sub:
            "Check your answers. Confirming saves the profile and unlocks Portfolio.",
        },
        "7": {
          label: "Type",
          eyebrow: "Portfolio · How do you want to start?",
          title: "How do you want to build the portfolio?",
          sub:
            "Choose the starting point. You can change your mind at any time.",
        },
        "8": {
          label: "Purpose",
          eyebrow: "Portfolio · 1 of 5 - Purpose",
          title: "Purpose",
          sub: "Define what this portfolio is for.",
        },
        "9": {
          label: "Time",
          eyebrow: "Portfolio · 2 of 5 - Time and capital",
          title: "Time and capital",
          sub: "Horizon, currency and initial capital.",
        },
        "10": {
          label: "Risk",
          eyebrow: "Portfolio · 3 of 5 - Risk",
          title: "Portfolio risk",
          sub: "Choose how much to use the already calculated maximum profile.",
        },
        "11": {
          label: "Prefs",
          eyebrow: "Portfolio · 4 of 5 - Preferences",
          title: "Preferences",
          sub: "FX hedge, geographies, instruments and optional allocation.",
        },
        "12": {
          label: "Generate",
          eyebrow: "Portfolio · 5 of 5 - Review",
          title: "Review",
          sub: "Check everything and generate the proposal.",
        },
      },
      portfolioType: {
        newTitle: "Build from zero",
        newDesc:
          "We start from your profile and generate a tailored proposal with clear motivations and trade-offs.",
        newBadge: "Recommended to start",
        importTitle: "Import portfolio",
        importDesc:
          "Already have a portfolio? We use this as the starting point in the new wizard too.",
        importBadge: "For existing investors",
      },
      nav: {
        initialHint: "Answers are saved when you complete the profile.",
        profilePhase: "Phase 1 of 2 · Investor profile",
        portfolioPhase: "Phase 2 of 2 · Portfolio",
        back: "Back",
        startProfile: "Start profile",
        savingProfile: "Saving profile...",
        toPortfolio: "Continue to portfolio",
        toImport: "Go to import",
        generate: "Generate portfolio",
        next: "Next",
      },
      errors: {
        saveProfile:
          "I could not save the investor profile. Try again shortly.",
        saveProfileNetwork:
          "Network error while saving the profile. Try again.",
        generatePortfolio:
          "Profile saved, but I could not generate the proposal.",
        generateAiUnavailable:
          "The AI service is temporarily unavailable. Please try again shortly.",
        generateIncompleteMarketData:
          "The proposal was not saved because one or more instruments are missing complete price, currency or quantity data. Try again: we will choose a more robust mix.",
        generateMarketDataUnavailable:
          "The market data service is temporarily unavailable. No portfolio was saved. Try again shortly or return to your choices.",
        generateAmountTooLow:
          "Amount too low to build this proposal with whole shares.",
        generateUniverseTooSmall:
          "With this capital we cannot find enough buyable instruments to build a solid proposal. Increase the amount or try again with fewer constraints.",
        generateConstraintsUnavailable:
          "With the current choices, there are not enough compatible instruments to build a portfolio that respects every limit. No portfolio was saved. You can review your portfolio choices.",
        generateMissingSetup:
          "Enter a base currency and initial capital of at least 500 in the base currency before creating the portfolio.",
        generateAllEquityInvalid:
          "We could not record your confirmation for the 100% equity portfolio. Return to the risk choice and confirm it again.",
        portfolioLimitReached:
          "You already have 2 saved portfolios. Delete one before creating another.",
        generateNetwork:
          "Network error. Check the connection and try again.",
      },
      profileSaving: {
        title: "Saving the profile",
        subtitle:
          "I am fixing goals, risk and constraints before building the portfolio.",
        steps: ["Profile", "Risk", "Ready"],
      },
      generation: {
        errorTitle: "Something did not work",
        title: "Building the proposal",
        errorSubtitle:
          "The profile remains editable. You can retry without losing your answers.",
        reviewChoicesSubtitle:
          "Your profile remains saved and your answers will not be lost.",
        subtitle:
          "The profile is already saved. Now I generate the portfolio in the correct flow.",
        retry: "Retry",
        reviewChoices: "Review choices",
        steps: [
          "Reading the macroeconomic context",
          "Selecting from the investable universe (250+ assets)",
          "Calibrating on the risk profile",
          "Building the explained proposal",
        ],
      },
    },
  },
} as const;

export function getUiCopy(locale: UiLocale) {
  return UI_COPY[locale];
}
