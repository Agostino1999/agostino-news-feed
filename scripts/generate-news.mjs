import fs from "node:fs/promises";
import { LEGA_MINISTER_QUERIES, matchesLegaNews, selectEditorialNews } from "./editorial-selection.mjs";
import { sanitizeFeedArticle } from "../source-policy.mjs";
import { extractFeedImage } from "../feed-images.mjs";

const VERSION = "V13-CHRONOLOGICAL-LIVE";
const OUT = "news.json";
const MAX_ITEMS = 300;
const MIN_GOOD_ITEMS = 100;
const REQUEST_DELAY_MS = 650;
const MAX_RETRIES = 3;

// Query sequenziali con copertura dedicata a sport e mercato generale.
const QUERIES = [
  ["Politica", "politica Italia when:1h"],
  ["Governo", "governo Meloni when:1h"],
  ["Politica", "politica italiana parlamento maggioranza opposizione when:1d"],
  ["Politica", "partiti italiani parlamento politica when:1d"],
  ["Governo", "governo Meloni consiglio ministri decreto ministeri when:1d"],

  ["Cronaca", "cronaca Italia when:1h"],
  ["Cronaca", "cronaca Italia arrestato aggressione incidente when:1d"],
  ["Cronaca", '"TGCOM24" when:1d', "tgcom24"],
  ["Cronaca", '"Sky TG24" when:1d', "sky tg24"],
  ["Cronaca", '"Libero Quotidiano" when:1d', "libero"],
  ["Cronaca", '"Il Giornale" when:1d', "il giornale"],
  ["Cronaca", '"Il Tempo" when:1d', "il tempo"],
  ["Cronaca", '"Il Messaggero" when:1d', "il messaggero"],
  ["Cronaca", '"SalernoToday" when:1d', "salernotoday"],
  ["Cronaca", '"NapoliToday" when:1d', "napolitoday"],
  ["Cronaca", '"RomaToday" when:1d', "romatoday"],
  ["Cronaca", '"MilanoToday" when:1d', "milanotoday"],
  ["Cronaca", '"TrentoToday" when:1d', "trentotoday"],
  ["Sicurezza", "polizia carabinieri arrestato sicurezza Italia when:1d"],

  ["Lega", 'Salvini when:1h'],
  ["Lega", 'Salvini when:6h'],
  ["Lega", '"Matteo Salvini" when:1d'],
  ["Lega", '"Lega" politica when:2d -calcio -serie'],
  ["Lega", 'Lega politica when:6h -calcio -serie'],
  ...LEGA_MINISTER_QUERIES,

  ["Immigrazione", "immigrazione migranti Italia when:1h"],
  ["Immigrazione", "immigrazione migranti sbarchi ONG rimpatri Italia when:1d"],
  ["Immigrazione", "Lampedusa migranti sbarchi Italia when:2d"],
  ["Immigrazione", "migranti irregolari CPR rimpatri accoglienza Italia when:2d"],

  ["Crimini & immigrazione", "straniero arrestato Italia when:1d"],
  ["Crimini & immigrazione", "immigrato arrestato Italia when:1d"],
  ["Crimini & immigrazione", "irregolare arrestato Italia when:1d"],
  ["Crimini & immigrazione", "straniero aggressione violenza Italia when:1d"],
  ["Crimini & immigrazione", "straniero rapina furto Italia when:1d"],
  ["Crimini & immigrazione", "immigrato rapina aggressione arrestato Italia when:1d"],
  ["Crimini & immigrazione", "irregolare aggressione rapina Italia when:1d"],

  [
    "Storie umane",
    '"salvato" OR "salvata" OR "soccorso" OR "soccorsa" OR "ritrovato" OR "ritrovata" Italia when:2d'
  ],
  [
    "Storie umane",
    '"fuori pericolo" OR "salva la vita" OR "gesto eroico" Italia when:3d'
  ],

  ["Trasporti", "trasporti infrastrutture ferrovie autostrade Italia when:1d"],
  ["Trasporti", '"Ponte sullo Stretto" Salvini MIT when:2d'],
  ["Europa", '"Unione Europea" Italia Commissione Parlamento Europeo when:1d'],
  ["Esteri", "esteri Europa USA guerra diplomazia when:1d"],
  ["Esteri", "Ucraina Russia USA Europa when:1h"],

  ["Juventus", "Juventus when:1h"],
  ["Juventus", "Juventus when:1d"],
  ["Calciomercato", "calciomercato when:1h"],
  ["Calciomercato", "calciomercato acquisti cessioni prestiti trattative when:1d"],
  ["Sport", "calcio Serie A when:1h"],
  ["Sport", '(Italia OR azzurri OR azzurre OR azzurrini OR azzurrine) (mondiali OR mondiale OR "campione del mondo" OR "campioni del mondo") when:2h'],
  ["Sport", "tennis Formula 1 MotoGP when:1d"],
  ["Sport", "atletica nuoto basket volley ciclismo when:1d"]
];

const DIRECT_FEEDS = [
  {
    source: "ANSA",
    category: "Cronaca",
    url: "https://www.ansa.it/",
    format: "ansa-flash"
  },
  {
    source: "ANSA",
    category: "Cronaca",
    url: "https://www.ansa.it/sito/ansait_rss.xml"
  },
  {
    source: "ANSA",
    category: "Cronaca",
    url: "https://www.ansa.it/sito/notizie/topnews/topnews_rss.xml"
  },
  {
    source: "ANSA",
    category: "Politica",
    url: "https://www.ansa.it/sito/notizie/politica/politica_rss.xml"
  },
  {
    source: "ANSA",
    category: "Cronaca",
    url: "https://www.ansa.it/sito/notizie/cronaca/cronaca_rss.xml"
  },
  {
    source: "Corriere della Sera",
    category: "Cronaca",
    url: "https://www.corriere.it/feed-hp/homepage-restyle-2025.xml"
  },
  {
    source: "Il Giorno",
    category: "Cronaca",
    url: "https://www.ilgiorno.it/rss"
  },
  {
    source: "Il Giorno",
    category: "Cronaca",
    url: "https://www.ilgiorno.it/rss/lecco"
  },
  {
    source: "il manifesto",
    category: "Cronaca",
    url: "https://ilmanifesto.it/feed/"
  },
  {
    source: "il manifesto",
    category: "Cronaca",
    url: "https://ilmanifesto.it/feed/?paged=2"
  },
  {
    source: "La Verità",
    category: "Cronaca",
    url: "https://www.laverita.info/feed"
  }
];

const sleep = (ms) =>
  new Promise((resolve) =>
    setTimeout(resolve, ms)
  );

function decodeEntities(s = "") {
  const named = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
    rsquo: "’",
    lsquo: "‘",
    rdquo: "”",
    ldquo: "“",
    ndash: "–",
    mdash: "—",
    agrave: "à",
    egrave: "è",
    eacute: "é",
    igrave: "ì",
    ograve: "ò",
    ugrave: "ù"
  };

  let out = s;

  for (let i = 0; i < 3; i++) {
    const prev = out;

    out = out
      .replace(
        /&#(\d+);/g,
        (_, n) =>
          String.fromCodePoint(Number(n))
      )
      .replace(
        /&#x([0-9a-f]+);/gi,
        (_, n) =>
          String.fromCodePoint(parseInt(n, 16))
      )
      .replace(
        /&([A-Za-z]+);/g,
        (match, name) =>
          Object.prototype.hasOwnProperty.call(named, name)
            ? named[name]
            : match
      );

    if (out === prev) {
      break;
    }
  }

  return out;
}

function cleanText(t = "") {
  return decodeEntities(
    t
      .replace(
        /<!\[CDATA\[(.*?)\]\]>/gs,
        "$1"
      )
      .replace(
        /<[^>]*>/g,
        ""
      )
  )
    .replace(
      /\s+/g,
      " "
    )
    .trim();
}

function tag(item, name) {
  const match = item.match(
    new RegExp(
      `<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`,
      "i"
    )
  );

  return match
    ? cleanText(match[1])
    : "";
}

function normalize(s = "") {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(
      /[\u0300-\u036f]/g,
      ""
    )
    .replace(
      /[^a-z0-9 ]/g,
      " "
    )
    .replace(
      /\s+/g,
      " "
    )
    .trim();
}

const DEDUP_STOPWORDS = new Set([
  "a",
  "ad",
  "al",
  "alla",
  "alle",
  "allo",
  "ai",
  "agli",
  "anche",
  "che",
  "chi",
  "con",
  "da",
  "dal",
  "dalla",
  "dalle",
  "dei",
  "del",
  "della",
  "delle",
  "di",
  "e",
  "ed",
  "gli",
  "ha",
  "hanno",
  "il",
  "in",
  "la",
  "le",
  "lo",
  "ma",
  "nel",
  "nella",
  "nelle",
  "non",
  "o",
  "per",
  "piu",
  "su",
  "sul",
  "sulla",
  "tra",
  "un",
  "una",
  "uno"
]);

function titleTokens(title = "") {
  return normalize(title)
    .split(" ")
    .filter(
      (token) =>
        token.length >= 3 &&
        !DEDUP_STOPWORDS.has(token)
    );
}

function tokenSet(title = "") {
  return new Set(
    titleTokens(title)
  );
}

function intersectionSize(a, b) {
  let count = 0;

  for (const token of a) {
    if (b.has(token)) {
      count++;
    }
  }

  return count;
}

function jaccardSimilarity(a, b) {
  if (!a.size || !b.size) {
    return 0;
  }

  const intersection =
    intersectionSize(a, b);

  const union =
    a.size +
    b.size -
    intersection;

  return union
    ? intersection / union
    : 0;
}

function containmentSimilarity(a, b) {
  if (!a.size || !b.size) {
    return 0;
  }

  return (
    intersectionSize(a, b) /
    Math.min(a.size, b.size)
  );
}

function significantNumbers(title = "") {
  return new Set(
    (
      normalize(title)
        .match(/\b\d+\b/g)
      ||
      []
    ).filter((number) => {
      const n = Number(number);

      return !(
        n >= 1900 &&
        n <= 2100
      );
    })
  );
}

function conflictingNumbers(titleA, titleB) {
  const a =
    significantNumbers(titleA);

  const b =
    significantNumbers(titleB);

  if (!a.size || !b.size) {
    return false;
  }

  return (
    intersectionSize(a, b) === 0
  );
}

function eventClasses(text = "") {
  const value =
    normalize(text);

  const classes =
    new Set();

  if (
    /\b(morto|morta|morti|morte|decedut|scomparso|scomparsa|addio)\w*/.test(value)
  ) {
    classes.add("death");
  }

  if (
    /\b(arrestat|fermato|fermata|carcere|custodia cautelare)\w*/.test(value)
  ) {
    classes.add("arrest");
  }

  if (
    /\b(rapin|furto|scipp|borseggi)\w*/.test(value)
  ) {
    classes.add("robbery");
  }

  if (
    /\b(aggress|accoltell|picchi|pugni|rissa)\w*/.test(value)
  ) {
    classes.add("assault");
  }

  if (
    /\b(omicid|ucciso|uccisa|uccide|assassin)\w*/.test(value)
  ) {
    classes.add("homicide");
  }

  if (
    /\b(salvat|soccor|ritrovat|fuori pericolo)\w*/.test(value)
  ) {
    classes.add("rescue");
  }

  if (
    /\b(firma|accordo|prestito|cessione|acquisto|ingaggio|trattativa)\w*/.test(value)
  ) {
    classes.add("transfer");
  }

  return classes;
}

function shareEventClass(a, b) {
  return (
    intersectionSize(
      eventClasses(
        `${a.title || ""} ${a.summary || ""}`
      ),
      eventClasses(
        `${b.title || ""} ${b.summary || ""}`
      )
    ) > 0
  );
}

const ENTITY_EXCLUSIONS = new Set([
  "Italia",
  "Italiano",
  "Italiana",
  "Europa",
  "Europea",
  "Europeo",
  "Usa",
  "USA",
  "Ue",
  "UE",
  "Serie",
  "Google",
  "News",
  "Video",
  "Diretta",
  "Ultima"
]);

function entityTokens(title = "") {
  const words =
    title.match(
      /\b[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’-]{2,}\b/g
    )
    ||
    [];

  return new Set(
    words.filter(
      (word) =>
        !ENTITY_EXCLUSIONS.has(word)
    )
  );
}

function shareNamedEntity(a, b) {
  const ea =
    entityTokens(a.title || "");

  const eb =
    entityTokens(b.title || "");

  return (
    ea.size > 0 &&
    eb.size > 0 &&
    intersectionSize(ea, eb) > 0
  );
}

const TRANSFER_ENTITY_EXCLUSIONS = new Set([
  "Juventus", "Juve", "Palermo", "Calcio", "Bianconeri", "Bianconero", "Rosanero", "Rosaneri"
]);

function specificTransferEntities(title = "") {
  return new Set([...entityTokens(title)].filter(entity => !TRANSFER_ENTITY_EXCLUSIONS.has(entity)));
}

function isMultiTopicTransferTitle(title = "") {
  const parts = String(title).split(/(?:[.;]|\s[|–—]\s)\s*/).filter(Boolean);
  if (parts.length < 2) return false;
  const entities = parts.map(specificTransferEntities);
  return entities.some((left, index) => entities.some((right, otherIndex) =>
    otherIndex > index && left.size > 0 && right.size > 0 && intersectionSize(left, right) === 0
  ));
}

function hoursBetween(a, b) {
  const ta =
    new Date(a.pubDate)
      .getTime();

  const tb =
    new Date(b.pubDate)
      .getTime();

  if (
    !Number.isFinite(ta) ||
    !Number.isFinite(tb)
  ) {
    return Infinity;
  }

  return (
    Math.abs(ta - tb) /
    3600000
  );
}

function isDuplicateArticle(a, b) {
  const titleA =
    normalize(a.title || "");

  const titleB =
    normalize(b.title || "");

  if (!titleA || !titleB) {
    return false;
  }

  if (titleA === titleB) {
    return true;
  }

  const ageDifference =
    hoursBetween(a, b);

  if (ageDifference > 36) {
    return false;
  }

  if (
    conflictingNumbers(
      a.title,
      b.title
    )
  ) {
    return false;
  }

  const tokensA =
    tokenSet(a.title);

  const tokensB =
    tokenSet(b.title);

  const shared =
    intersectionSize(
      tokensA,
      tokensB
    );

  const jaccard =
    jaccardSimilarity(
      tokensA,
      tokensB
    );

  const containment =
    containmentSimilarity(
      tokensA,
      tokensB
    );

  if (
    shared >= 4 &&
    jaccard >= 0.58 &&
    containment >= 0.72
  ) {
    return true;
  }

  if (
    shared >= 5 &&
    containment >= 0.82
  ) {
    return true;
  }

  // Modalità prudente:
  // stessa entità + stesso tipo di evento + massimo 18 ore.
  if (
    ageDifference <= 18 &&
    shareNamedEntity(a, b) &&
    shareEventClass(a, b)
  ) {
    const aEvents = eventClasses(`${a.title || ""} ${a.summary || ""}`);
    const bEvents = eventClasses(`${b.title || ""} ${b.summary || ""}`);
    const transferPair = aEvents.has("transfer") && bEvents.has("transfer");
    if (transferPair && (isMultiTopicTransferTitle(a.title) || isMultiTopicTransferTitle(b.title))) return false;
    return true;
  }

  return false;
}

function sourceFromTitle(title = "") {
  const parts =
    title.split(" - ");

  return parts.length > 1
    ? parts.pop().trim()
    : "Google News";
}

function stripSource(title, source) {
  const suffix =
    ` - ${source}`;

  return title.endsWith(suffix)
    ? title
        .slice(
          0,
          -suffix.length
        )
        .trim()
    : title;
}

function googleUrl(query) {
  return (
    "https://news.google.com/rss/search?q=" +
    encodeURIComponent(query) +
    "&hl=it&gl=IT&ceid=IT:it"
  );
}

function parseGoogle(xml, category) {
  const items =
    xml.match(
      /<item>[\s\S]*?<\/item>/gi
    )
    ||
    [];

  return items
    .map((item) => {
      const rawTitle =
        tag(item, "title");

      const rssSource =
        tag(item, "source");

      const sourceHomepage = decodeEntities(item.match(/<source\b[^>]*\burl=["']([^"']+)["']/i)?.[1] || "");

      const source =
        rssSource &&
        rssSource !== "Google News"
          ? rssSource
          : sourceFromTitle(rawTitle);

      const title =
        stripSource(
          rawTitle,
          source
        );

      const pubDate =
        tag(item, "pubDate");

      const link =
        tag(item, "link");

      const summary =
        tag(item, "description");

      const image =
        extractFeedImage(item);

      if (
        !title ||
        !link ||
        !pubDate
      ) {
        return null;
      }

      return {
        title,
        summary,
        link,
        image,
        source,

        category,

        categories: [
          category
        ],

        pubDate,

        googlePubDate:
          pubDate,

        originalPubDate:
          null,

        dateSource:
          "google",

        isVideo:
          /\b(video|filmato|filmati|telecamere|ripreso|ripresa|riprese)\b/i.test(
            `${title} ${summary}`
          ),

        sources: [
          {
            source,
            link,
            sourceHomepage,
            pubDate
          }
        ]
      };
    })
    .filter(Boolean)
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
}


function directLink(item) {
  const normal =
    tag(item, "link");

  if (normal) {
    return normal;
  }

  const match =
    item.match(
      /<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i
    );

  return match
    ? cleanText(match[1])
    : "";
}

function directDate(item) {
  return (
    tag(item, "pubDate") ||
    tag(item, "published") ||
    tag(item, "updated") ||
    tag(item, "dc:date")
  );
}


function parseAnsaFlash(html, feed) {
  const markers = [
    ...html.matchAll(
      />\s*FLASH\s*</gi
    )
  ];

  for (const marker of markers) {
    const segment =
      html.slice(
        marker.index,
        marker.index + 12000
      );

    const updateIndex =
      segment.search(
        /Aggiornamento a breve/i
      );

    if (updateIndex < 0) {
      continue;
    }

    const area =
      segment.slice(
        0,
        updateIndex
      );

    const headings = [
      ...area.matchAll(
        /<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/gi
      )
    ];

    const selected =
      headings
        .map((match) => ({
          html:
            match[0],
          title:
            cleanText(
              match[1]
            )
        }))
        .find((item) =>
          item.title.length >= 10 &&
          !/^flash$/i.test(
            item.title
          )
        );

    if (!selected) {
      continue;
    }

    const title =
      selected.title
        .replace(
          /^\s*\+{2,}\s*/,
          ""
        )
        .replace(
          /\s*\+{2,}\s*$/,
          ""
        )
        .trim();

    if (!title) {
      continue;
    }

    const rawLink =
      selected.html.match(
        /\bhref=["']([^"']+)["']/i
      )?.[1] ||
      feed.url;

    let link =
      feed.url;

    try {
      link =
        new URL(
          rawLink,
          feed.url
        ).toString();
    } catch {
      link =
        feed.url;
    }

    const pubDate =
      new Date()
        .toISOString();

    const summary =
      "FLASH ANSA - aggiornamento a breve";

    return [
      {
        title,
        summary,
        link,
        image:
          null,
        source:
          feed.source,
        category:
          feed.category,
        categories: [
          feed.category
        ],
        pubDate,
        googlePubDate:
          null,
        originalPubDate:
          pubDate,
        dateSource:
          "original",
        isBreaking:
          true,
        isVideo:
          false,
        sources: [
          {
            source:
              feed.source,
            link,
            originalURL:
              link,
            pubDate,
            originalPubDate:
              pubDate,
            dateSource:
              "original"
          }
        ]
      }
    ];
  }

  return [];
}

function parseDirectRss(xml, feed) {
  const items = [
    ...(xml.match(/<item\b[\s\S]*?<\/item>/gi) || []),
    ...(xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [])
  ];

  return items
    .slice(0, 50)
    .map((item) => {
      const title =
        tag(item, "title");

      const link =
        directLink(item);

      const pubDate =
        directDate(item);

      const summary =
        tag(item, "description") ||
        tag(item, "summary") ||
        tag(item, "content:encoded");

      if (
        !title ||
        !link ||
        !pubDate
      ) {
        return null;
      }

      return {
        title,
        summary,
        link,
        image:
          extractFeedImage(item),
        source:
          feed.source,
        category:
          feed.category,
        categories: [
          feed.category
        ],
        pubDate,
        googlePubDate:
          null,
        originalPubDate:
          pubDate,
        dateSource:
          "original",
        isVideo:
          /\b(video|filmato|filmati|telecamere|ripreso|ripresa|riprese)\b/i.test(
            `${title} ${summary}`
          ),
        sources: [
          {
            source:
              feed.source,
            link,
            originalURL:
              link,
            pubDate,
            originalPubDate:
              pubDate,
            dateSource:
              "original"
          }
        ]
      };
    })
    .filter(Boolean);
}

async function fetchDirectOne(feed) {
  let lastStatus = 0;

  for (
    let attempt = 1;
    attempt <= MAX_RETRIES;
    attempt++
  ) {
    try {
      const response =
        await fetch(
          feed.url,
          {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (compatible; AgostinoNewsFeed/7.0)",

              "Accept":
                "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",

              "Accept-Language":
                "it-IT,it;q=0.9,en;q=0.7"
            }
          }
        );

      lastStatus =
        response.status;

      const text =
        await response.text();

      const isFlash =
        feed.format ===
          "ansa-flash";

      if (
        response.ok &&
        (
          isFlash ||
          /<(?:item|entry)\b/i.test(text)
        )
      ) {
        return {
          ok: true,
          status:
            response.status,
          feed,
          news:
            isFlash
              ? parseAnsaFlash(
                  text,
                  feed
                )
              : parseDirectRss(
                  text,
                  feed
                )
        };
      }

      if (
        ![
          429,
          500,
          502,
          503,
          504
        ].includes(
          response.status
        )
      ) {
        break;
      }
    } catch (error) {
      console.error(
        "Direct feed error:",
        feed.url,
        error
      );
    }

    await sleep(
      1200 *
      attempt
    );
  }

  return {
    ok: false,
    status:
      lastStatus,
    feed,
    news: []
  };
}

async function fetchOne(category, query, expectedSource = "") {
  let lastStatus = 0;

  for (
    let attempt = 1;
    attempt <= MAX_RETRIES;
    attempt++
  ) {
    try {
      const response =
        await fetch(
          googleUrl(query),
          {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (compatible; AgostinoNewsFeed/5.0)",

              "Accept":
                "application/rss+xml, application/xml, text/xml, */*",

              "Accept-Language":
                "it-IT,it;q=0.9,en;q=0.7"
            }
          }
        );

      lastStatus =
        response.status;

      const text =
        await response.text();

      if (
        response.ok &&
        text.includes("<item>")
      ) {
        return {
          ok: true,

          status:
            response.status,

          category,

          query,

          news: (() => {
            const parsed = parseGoogle(
              text,
              category
            );
            if (!expectedSource) return parsed;
            const expected = normalize(expectedSource);
            return parsed.filter(article =>
              normalize(article.source || "").includes(expected)
            );
          })()
        };
      }

      if (
        ![
          429,
          500,
          502,
          503,
          504
        ].includes(
          response.status
        )
      ) {
        break;
      }
    } catch (error) {
      console.error(
        "Fetch error:",
        query,
        error
      );
    }

    await sleep(
      1200 *
      attempt
    );
  }

  return {
    ok: false,

    status:
      lastStatus,

    category,

    query,

    news: []
  };
}

function mergeSourceLists(target, incoming) {
  for (
    const source
    of incoming.sources || []
  ) {
    const exists =
      target.sources.some(
        (current) =>
          current.source === source.source &&
          current.link === source.link
      );

    if (!exists) {
      target.sources.push(source);
    }
  }
}

function mergeCategoryLists(target, incoming) {
  for (
    const category
    of incoming.categories ||
    [
      incoming.category
    ]
  ) {
    if (
      category &&
      !target.categories.includes(category)
    ) {
      target.categories.push(category);
    }
  }
}

function merge(items) {
  const merged = [];

  const ordered =
    [...items].sort(
      (a, b) =>
        new Date(b.pubDate) -
        new Date(a.pubDate)
    );

  for (
    const article
    of ordered
  ) {
    const duplicate =
      merged.find(
        (existing) =>
          isDuplicateArticle(
            existing,
            article
          )
      );

    if (!duplicate) {
      merged.push({
        ...article,

        categories: [
          ...(
            article.categories ||
            [
              article.category
            ]
          )
        ],

        sources: [
          ...(
            article.sources ||
            []
          )
        ]
      });

      continue;
    }

    mergeCategoryLists(
      duplicate,
      article
    );

    mergeSourceLists(
      duplicate,
      article
    );

    if (
      (
        article.summary ||
        ""
      ).length >
      (
        duplicate.summary ||
        ""
      ).length
    ) {
      duplicate.summary =
        article.summary;
    }

    duplicate.isVideo =
      Boolean(
        duplicate.isVideo ||
        article.isVideo
      );

    if (
      !duplicate.image &&
      article.image &&
      (duplicate.originalURL || duplicate.link) === (article.originalURL || article.link)
    ) {
      duplicate.image =
        article.image;
    }
  }

  return merged;
}

function removeCategory(categories, category) {
  const index =
    categories.indexOf(category);

  if (index !== -1) {
    categories.splice(
      index,
      1
    );
  }
}

function moveCategoryFirst(categories, category) {
  removeCategory(
    categories,
    category
  );

  categories.unshift(category);
}

function hasImmigrationContext(text) {
  // Require a migration topic: "irregolarità", hospital reception and
  // employment integration are unrelated even when a feed labels them otherwise.
  const people = /\b(immigra\w*|migranti?|extracomunitari[oaie]?|profugh\w*|rifugiat\w*|richiedent\w* asil\w*)\b/.test(text);
  const policy = /\b(sbarch\w*|sbarco|rimpatr\w*|cpr|lampedusa|barcon[ei]|ius soli|ius scholae|ius sanguinis|permess[oi] di soggiorno|asilo politic[oa]|protezione internazionale|decreto flussi|flussi migratori|centr[oi] di (?:accoglienza|permanenza|trattenimento)|centr[oi] per (?:il rimpatrio|i rimpatri))\b/.test(text);
  const foreignPeople = /\b(stranier[oaie]|extracomunitari[oaie]?|immigrat[oaie]|migrant[ei]|richiedent[ei] asilo|profugh[ioa]|rifugiat[oaie]|\d+enn[ei])\b/.test(text);
  const status = foreignPeople && /\b(irregolar[ei]|clandestin[oaie]|espuls[oaie]|espulsion[ei]|deportazion[ei])\b/.test(text);
  const integration = /\b(second[ae] generazion[ei]|genitori stranieri|cittadinanza italiana|riforma (?:della )?cittadinanza|referendum (?:sulla )?cittadinanza)\b/.test(text);
  const seaRescue = /\b(ong|hotspot)\b/.test(text) && /\b(migranti?|sbarch\w*|soccors\w*|mediterraneo|lampedusa)\b/.test(text);
  return people || policy || status || integration || seaRescue;
}

function finalClassify(article) {
  const text =
    normalize(
      `${article.title || ""} ${article.summary || ""}`
    );

  const categories = [
    ...(
      article.categories ||
      [
        article.category
      ]
    ).filter(Boolean)
  ];

  const add =
    (category) => {
      if (
        category &&
        !categories.includes(category)
      ) {
        categories.push(category);
      }
    };

  const hasLega = matchesLegaNews(article);

  const immigration = hasImmigrationContext(normalize(article.title || ""));

  const crime =
    /\b(arrest|rapin|aggress|omicid|tentato omicidio|furto|violenz|stupro|stupr|molest|accoltell|coltell|pugni|picchi|rissa|spaccio|droga|evas|fuga|poliziott|carabinier|agente|denunciat|fermato|minacc|sequestr|scipp|borseggi)\w*/.test(text);

  const government =
    /\b(governo|meloni|palazzo chigi|consiglio ministri|ministro|ministra|ministero|decreto legge|decreto legislativo)\b/.test(text);

  const politics =
    government
    ||
    /\b(parlament|senato|camera deputat|maggioranza|opposizione|partit|elezion|coalizion|segretari|presidente regione)\w*/.test(text)
    ||
    hasLega;

  const juventus =
    /\b(juventus|juve|bianconer)\w*/.test(text);

  const market =
    /\bcalciomercato\b/.test(text)
    || (
      /\b(acquist|cession|prestito|trattativ|offerta|accordo|firma|ingaggio|riscatto|parametro zero|trasferiment|entourage|procurator|obiettivo di mercato)\w*/.test(text)
      && /\b(calcio|calciator|allenator|portier|difensor|centrocampist|attaccant|juventus|juve|milan|inter|napoli|roma|lazio|atalanta|bologna|cagliari|como|cremonese|fiorentina|genoa|lecce|palermo|parma|pisa|sassuolo|torino|udinese|venezia|verona|serie a)\b/.test(text)
    );

  const sport =
    /\b(calcio|serie [abc]|champions league|europa league|conference league|fifa|uefa|tennis|us open|wimbledon|roland garros|coppa davis|atp|wta|formula 1|formula uno|gran premio|motogp|moto gp|atletica|nuoto|basket|pallacanestro|volley|pallavolo|ciclismo|rugby|mondiali|olimpiad|paralimpiad)\w*/.test(text)
    || /\bsci(?: alpino| di fondo)?\b/.test(text)
    || /\b(sinner|sabalenka|federer|alcaraz|djokovic|musetti|berrettini|leclerc|verstappen|hamilton|antonelli|spalletti)\b/.test(text)
    || (/\b\d{1,2}\s*[-–]\s*\d{1,2}\b/.test(String(article.title || "")) && /\b(vince|vincono|batt|ko|sconfitt|gara|partita|match|campionat)\w*/.test(text))
    || /\b(tifos|tagliand|probabili formazion|dove vederl|grandi corse)\w*/.test(text);

  const humanSubject =
    /\b(person|bimb|bambin|ragazz|giovane|uomo|donna|anzian|figli|figlia|madre|padre|famiglia|escursionist|automobilist|pazient|clochard|senza dimora|italian[oa])\w*/.test(text);
  const animalSubject =
    /\b(cane|cani|cucciol|gatto|gatti|animale|animali|bovino|cavallo|capriolo|delfin|tartarug)\w*/.test(text);
  const rescueAction =
    /\b(salvat|soccors|ritrovat|rintracciat|recuperat|liberat|messo in salvo|fuori pericolo|riabbracci|sopravviss|adottat)\w*/.test(text);
  const explicitPositive =
    /\b(salva la vita|salvano la vita|vite salvate|gesto eroico|lieto fine|torna a camminare|riprende a camminare|si risveglia|torna a casa)\b/.test(text);
  const solidarity =
    /\b(solidariet|raccolta fondi|benefic|volontari|comunita si mobilita)\w*/.test(text)
    && /\b(aiut|don|regal|offr|famiglia|bambin|anzian|malat|difficolta)\w*/.test(text);
  const reunion =
    /\b(riabbracci|ritrovat|rintracciat|torna a casa|torna indietro)\w*/.test(text)
    && humanSubject;
  const rescuedByResponders =
    /\b(salvat|soccors|ritrovat)\w*/.test(text)
    && /\b(polizi|carabinier|vigili del fuoco|medic|sanitari|passanti)\w*/.test(text);
  const familyPair = /\b(padre|papa|madre|mamma|poliziott|carabinier)\w*/.test(text) && /\b(figli[oa]|figli)\w*/.test(text);
  const sharedService = /\b(poliziott|polizi|carabinier|vigili del fuoco|infermier|medic|sanitari)\w*/.test(text)
    && /\b(insieme|fianco a fianco|stesso turno|ultimo turno|passaggio di testimone|cambio della guardia)\b/.test(text);
  const fatalNegative =
    /\b(mort|muor|decedut|cadavere|uccis|omicid|strage|si suicida|si toglie la vita)\w*/.test(text);
  const humanPositive =
    ((rescueAction && (humanSubject || animalSubject)) || explicitPositive || solidarity || reunion || rescuedByResponders || (familyPair && sharedService))
    && !fatalNegative;

  const transport =
    /\b(trasport|treno|ferrovi|autostrad|ponte sullo stretto|infrastruttur|aeroport|porto|metropolitana|metro|tav)\w*/.test(text);

  const europe =
    /\b(unione europea|commissione europea|parlamento europeo|bruxelles|consiglio europeo|ue)\b/.test(text);

  if (hasLega) {
    add("Lega");
  } else {
    removeCategory(
      categories,
      "Lega"
    );
  }

  if (immigration) {
    add("Immigrazione");
  } else {
    removeCategory(
      categories,
      "Immigrazione"
    );
  }

  if (
    immigration &&
    crime
  ) {
    add(
      "Crimini & immigrazione"
    );
  } else {
    removeCategory(
      categories,
      "Crimini & immigrazione"
    );
  }

  if (crime) {
    add("Sicurezza");
  }

  if (government) {
    add("Governo");
  }

  if (politics) {
    add("Politica");
  }

  if (juventus) {
    add("Juventus");
  } else {
    removeCategory(
      categories,
      "Juventus"
    );
  }

  if (market) {
    add("Calciomercato");
    removeCategory(categories, "Sport");
  } else {
    removeCategory(
      categories,
      "Calciomercato"
    );
    if (sport) add("Sport");
    else removeCategory(categories, "Sport");
  }

  if (humanPositive) {
    add("Storie umane");
  } else {
    removeCategory(
      categories,
      "Storie umane"
    );
  }

  if (transport) {
    add("Trasporti");
  }

  if (europe) {
    add("Europa");
  }

  const hasSpecificCategory = categories.some(category => category !== "Cronaca");
  if (hasSpecificCategory) {
    removeCategory(categories, "Cronaca");
  }

  if (
    immigration &&
    crime
  ) {
    moveCategoryFirst(
      categories,
      "Crimini & immigrazione"
    );
  } else if (hasLega) {
    moveCategoryFirst(
      categories,
      "Lega"
    );
  } else if (market) {
    moveCategoryFirst(
      categories,
      "Calciomercato"
    );
  } else if (juventus) {
    moveCategoryFirst(
      categories,
      "Juventus"
    );
  } else if (sport) {
    moveCategoryFirst(categories, "Sport");
  } else if (humanPositive) {
    moveCategoryFirst(
      categories,
      "Storie umane"
    );
  }

  if (!categories.length) {
    categories.push("Cronaca");
  }

  return {
    ...article,

    category:
      categories[0],

    categories
  };
}

async function readPrevious() {
  try {
    const raw =
      await fs.readFile(
        OUT,
        "utf8"
      );

    const parsed =
      JSON.parse(raw);

    return Array.isArray(
      parsed.news
    )
      ? parsed
      : null;
  } catch {
    return null;
  }
}

async function main() {
  console.log(
    `Starting ${VERSION}`
  );

  console.log(
    `Total queries: ${QUERIES.length}`
  );

  const previous =
    await readPrevious();

  const results = [];

  for (
    let i = 0;
    i < QUERIES.length;
    i++
  ) {
    const [
      category,
      query,
      expectedSource = ""
    ] =
      QUERIES[i];

    const result =
      await fetchOne(
        category,
        query,
        expectedSource
      );

    results.push(result);

    console.log(
      `[${i + 1}/${QUERIES.length}] ` +
      `${category}: ` +
      `${result.ok ? "OK" : "FAIL"} ` +
      `status=${result.status} ` +
      `items=${result.news.length}`
    );

    if (
      i <
      QUERIES.length - 1
    ) {
      await sleep(
        REQUEST_DELAY_MS
      );
    }
  }

  const directResults =
    await Promise.all(
      DIRECT_FEEDS.map(
        fetchDirectOne
      )
    );

  for (const result of directResults) {
    console.log(
      `Direct ${result.feed.url}: ` +
      `${result.ok ? "OK" : "FAIL"} ` +
      `status=${result.status} ` +
      `items=${result.news.length}`
    );
  }

  const successful =
    results.filter(
      (result) =>
        result.ok
    );

  const successfulDirect =
    directResults.filter(
      (result) =>
        result.ok
    );

  const errors = {};

  for (
    const result
    of results.filter(
      (result) =>
        !result.ok
    )
  ) {
    const key =
      String(
        result.status ||
        0
      );

    errors[key] =
      (
        errors[key] ||
        0
      ) + 1;
  }

  const rawGoogleItems =
    successful.flatMap(
      (result) =>
        result.news
    )
      .map(sanitizeFeedArticle)
      .filter(Boolean);

  const rawDirectItems =
    successfulDirect.flatMap(
      (result) =>
        result.news
    )
      .map(sanitizeFeedArticle)
      .filter(Boolean);

  const rawItems = [
    ...rawDirectItems,
    ...rawGoogleItems
  ];

  const mergedItems =
    merge(
      rawItems
    );

  console.log(
    `Dedup: ${rawItems.length} raw -> ${mergedItems.length} unique ` +
    `(${rawDirectItems.length} direct newsroom items)`
  );

  const classifiedNews =
    mergedItems
      .map(finalClassify)
      .map(sanitizeFeedArticle)
      .filter(Boolean)
      .sort(
        (a, b) =>
          new Date(b.pubDate) -
          new Date(a.pubDate)
      );

  const news =
    selectEditorialNews(classifiedNews, { limit: MAX_ITEMS, previousNews: previous?.news || [] })
      .map(
        (
          article,
          index
        ) => ({
          ...article,

          id:
            `${normalize(article.title).slice(0, 70)}-` +
            `${new Date(article.pubDate).getTime()}-` +
            `${index}`,

          sourceCount:
            article.sources?.length ||
            1
        })
      );

  if (
    news.length <
      MIN_GOOD_ITEMS &&
    previous?.news?.length >=
      MIN_GOOD_ITEMS
  ) {
    console.log(
      `New feed too small (${news.length}). ` +
      `Keeping previous good feed (${previous.news.length}).`
    );

    const previousNews = selectEditorialNews(
      previous.news.map(sanitizeFeedArticle).filter(Boolean),
      { limit: MAX_ITEMS }
    );

    const payload = {
      ...previous,

      version:
        VERSION,

      lastAttempt:
        new Date()
          .toISOString(),

      refreshOk:
        false,

      successfulQueries:
        successful.length,

      totalQueries:
        QUERIES.length,

      successfulDirectFeeds:
        successfulDirect.length,

      totalDirectFeeds:
        DIRECT_FEEDS.length,

      errors,

      servedPreviousGood:
        true,

      total:
        previousNews.length,

      news:
        previousNews
    };

    await fs.writeFile(
      OUT,

      JSON.stringify(
        payload,
        null,
        2
      ) + "\n",

      "utf8"
    );

    return;
  }

  const payload = {
    success: true,

    version:
      VERSION,

    engine:
      "github-actions-v9-google-plus-direct-newsrooms",

    updatedAt:
      new Date()
        .toISOString(),

    lastAttempt:
      new Date()
        .toISOString(),

    refreshOk:
      news.length >=
      MIN_GOOD_ITEMS,

    successfulQueries:
      successful.length,

    totalQueries:
      QUERIES.length,

    successfulDirectFeeds:
      successfulDirect.length,

    totalDirectFeeds:
      DIRECT_FEEDS.length,

    directTotal:
      rawDirectItems.length,

    errors,

    servedPreviousGood:
      false,

    rawTotal:
      rawItems.length,

    deduplicatedTotal:
      mergedItems.length,

    total:
      news.length,

    news
  };

  await fs.writeFile(
    OUT,

    JSON.stringify(
      payload,
      null,
      2
    ) + "\n",

    "utf8"
  );

  console.log(
    `Saved ${news.length} news to ${OUT}`
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

