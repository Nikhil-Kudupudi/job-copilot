/**
 * Deterministic fit scoring.
 *
 * The model used to return the number itself, which was not repeatable: three
 * identical requests at temperature 0 scored 65 / 68 / 72, and one of those
 * crossed the apply threshold. Hosted inference varies run to run regardless of
 * temperature, so the score is now computed here instead -- a pure function of
 * the job text and the master profile. Same posting in, same number out, every
 * time, and the weights below are inspectable and tunable.
 *
 * The model is still used for what it is reliably good at: pulling out the
 * company, title, location and salary for display and tracking.
 */

const WEIGHTS = { skills: 60, seniority: 25, domain: 15 };
const THRESHOLDS = { apply: 70, maybe: 50 };

/** Hard blockers. Any hit multiplies the final score down sharply. */
const BLOCKERS = [
  [/\b(?:active\s+)?(?:security\s+)?clearance\b/i, "security clearance required"],
  [/\bTS\/SCI\b|\btop secret\b/i, "top secret clearance required"],
  [/\b(?:us|u\.s\.)\s+citizens?(?:hip)?\s+(?:is\s+)?(?:required|only)\b/i, "US citizenship required"],
  [/\bmust be a (?:us|u\.s\.) citizen\b/i, "US citizenship required"],
  [/\b(?:no|not|without|unable to (?:offer|provide))\s+(?:visa\s+)?sponsorship\b/i, "no visa sponsorship"],
  [/\bdoes not (?:offer|provide) (?:visa\s+)?sponsorship\b/i, "no visa sponsorship"]
];
const BLOCKER_FACTOR = 0.45;

/** Domain overlap with the insurance / financial-services track in the profile. */
const DOMAIN_TERMS = [
  "insurance", "insurer", "insurers", "policy", "policies", "claims", "underwriting",
  "actuarial", "fintech", "financial services", "banking", "investment",
  "asset management", "capital markets", "payments"
];

/**
 * Technologies a data/ML/backend posting might ask for. Used only to size the
 * denominator: terms found in the posting but absent from the profile count as
 * gaps, so the score reflects coverage of what the role wants rather than the
 * raw size of the skill list.
 */
const VOCABULARY = [...new Set([
  // Languages and shells. Bare "go" is deliberately absent: at two characters
  // it matches ordinary prose ("we go fast") and would invent a gap.
  "python", "sql", "java", "scala", "golang", "rust", "c++", "c#", "kotlin",
  "typescript", "javascript", "bash", "powershell", "julia", "matlab", "sas",

  // Processing engines and dataframes
  "spark", "pyspark", "spark streaming", "flink", "beam", "hadoop", "mapreduce",
  "hive", "presto", "trino", "starburst", "dremio", "polars", "pyarrow",
  "pandas", "numpy", "duckdb", "dask",

  // Warehouses, lakehouse and file formats
  "snowflake", "databricks", "bigquery", "redshift", "synapse", "clickhouse",
  "firebolt", "motherduck", "teradata", "vertica", "greenplum", "delta lake",
  "iceberg", "hudi", "lakehouse", "unity catalog", "parquet", "avro", "orc",
  "protobuf",

  // Ingestion and change data capture
  "fivetran", "airbyte", "stitch", "meltano", "singer", "matillion",
  "informatica", "talend", "nifi", "debezium", "segment", "rudderstack", "hevo",
  "kafka connect", "cdc", "change data capture",

  // Transformation and modelling
  "dbt", "sqlmesh", "dataform", "medallion", "scd", "star schema",
  "snowflake schema", "data vault", "kimball", "dimensional", "data modeling",
  "data modelling", "normalization", "denormalization", "etl", "elt", "olap",
  "oltp", "data mesh",

  // Orchestration
  "airflow", "prefect", "dagster", "mage", "kestra", "luigi", "oozie",
  "argo workflows", "temporal", "step functions", "control-m", "autosys",

  // Streaming and messaging
  "kafka", "kinesis", "pulsar", "redpanda", "confluent", "ksqldb", "materialize",
  "schema registry", "rabbitmq", "sqs", "sns", "pubsub", "event hubs", "msk",

  // Data quality and observability
  "great expectations", "monte carlo", "soda", "datafold", "bigeye", "elementary",
  "anomalo", "deequ", "data quality", "data lineage", "data contract",
  "data observability",

  // Catalog and governance
  "datahub", "amundsen", "collibra", "alation", "atlan", "openmetadata",
  "purview", "glue catalog", "data catalog", "gdpr", "hipaa", "pii", "soc 2",

  // Activation / reverse ETL
  "hightouch",

  // BI and visualisation
  "tableau", "looker", "lookml", "power bi", "superset", "preset", "metabase",
  "quicksight", "thoughtspot", "domo", "qlik", "datawrapper", "streamlit",
  "plotly",

  // Databases
  "postgres", "postgresql", "mysql", "oracle", "sql server", "mongodb",
  "cassandra", "scylla", "hbase", "couchbase", "dynamodb", "redis",
  "elasticsearch", "opensearch", "neo4j", "cockroachdb", "planetscale",
  "supabase", "timescaledb", "influxdb",

  // Cloud platforms and services
  "aws", "gcp", "azure", "s3", "gcs", "adls", "hdfs", "glue", "athena",
  "lambda", "eventbridge", "sagemaker", "emr", "cloud run", "bigtable",
  "dataflow", "dataproc", "vertex ai", "azure ml", "eks", "ecs", "fargate",
  "cloudformation", "cdk", "serverless",

  // ML and MLOps
  "scikit-learn", "sklearn", "xgboost", "lightgbm", "catboost", "pytorch",
  "tensorflow", "keras", "mlflow", "kubeflow", "wandb", "dvc", "bentoml",
  "seldon", "feature store", "tecton", "triton", "onnx", "sagemaker pipelines",
  "model registry", "model monitoring", "experiment tracking",

  // AI and LLM systems
  "nlp", "llm", "rag", "faiss", "embeddings", "vector store", "vector database",
  "transformers", "huggingface", "langchain", "llamaindex", "pinecone",
  "weaviate", "qdrant", "chroma", "milvus", "pgvector", "prompt engineering",
  "fine-tuning",

  // Platform and DevOps
  "docker", "kubernetes", "terraform", "pulumi", "helm", "argocd", "ansible",
  "jenkins", "github actions", "gitlab ci", "circleci", "buildkite", "ci/cd",
  "linux", "datadog", "grafana", "prometheus", "splunk", "opentelemetry",
  "sentry",

  // Backend and APIs
  "rest api", "graphql", "grpc", "microservices", "express", "fastapi",
  "django", "flask", "react", "node.js", "nginx", "kafka streams", "sap dqm"
])];

/**
 * @param {string} jdText raw job description
 * @param {object} profile master profile
 * @param {{requiredYears?: number|null}} [hints] optional model-extracted hints
 */
export function scoreJob(jdText, profile, hints = {}) {
  const jd = normalize(jdText);
  const candidateYears = Number(profile.yearsExperience) || 0;

  // --- skills -------------------------------------------------------------
  // Coverage is measured strictly over the technologies the posting names and
  // the vocabulary recognises, so numerator and denominator stay symmetric.
  // (Crediting extra profile terms in the numerator alone inflated the ratio.)
  const owned = profileTerms(profile);
  const demanded = VOCABULARY.filter((term) => hasTerm(jd, term));
  const matched = demanded.filter((term) => owns(owned, term));
  const missing = demanded.filter((term) => !owns(owned, term));

  // Recognising nothing means the posting sits outside this vocabulary, not
  // that it is a half-match. Score it low and flag the result as unreliable.
  const lowSignal = demanded.length === 0;
  const coverage = lowSignal ? 0.2 : matched.length / demanded.length;

  // --- seniority ----------------------------------------------------------
  // An internship short-circuits the years requirement entirely, including the
  // model-supplied hint, so no stray number can penalise being over-qualified.
  const internship = INTERNSHIP.test(jdText);
  const requiredYears = internship
    ? null
    : yearsRequired(jdText) ?? numberOr(hints.requiredYears, null);
  const level = seniorityLevel(jdText);

  let seniorityFit = 1;
  if (requiredYears !== null && requiredYears > candidateYears) {
    // Four years beyond the candidate zeroes this component out.
    seniorityFit = Math.max(0, 1 - (requiredYears - candidateYears) / 4);
  }
  seniorityFit *= level.factor;

  // --- domain -------------------------------------------------------------
  const domainHits = DOMAIN_TERMS.filter((term) => hasTerm(jd, term));
  const domainFit = domainHits.length === 0 ? 0 : domainHits.length === 1 ? 0.6 : 1;

  // --- combine ------------------------------------------------------------
  const blockers = [
    ...new Set(BLOCKERS.filter(([re]) => re.test(jdText)).map(([, label]) => label))
  ];

  const base =
    WEIGHTS.skills * coverage +
    WEIGHTS.seniority * seniorityFit +
    WEIGHTS.domain * domainFit;

  const fitScore = clamp(Math.round(base * (blockers.length ? BLOCKER_FACTOR : 1)));

  return {
    fitScore,
    recommendation:
      fitScore >= THRESHOLDS.apply ? "apply" : fitScore >= THRESHOLDS.maybe ? "maybe" : "skip",
    rationale: explain({
      matchCount: matched.length,
      demandCount: demanded.length,
      lowSignal, internship,
      missing, requiredYears, candidateYears, level, domainHits, blockers
    }),
    breakdown: {
      coverage: round2(coverage),
      lowSignal,
      matched: matched.slice().sort(),
      missing: missing.slice().sort(),
      alsoNamed: [...owned].filter((t) => !demanded.includes(t) && hasTerm(jd, t)).sort(),
      requiredYears,
      candidateYears,
      internship,
      seniority: level.label,
      seniorityFit: round2(seniorityFit),
      domainFit: round2(domainFit),
      blockers,
      // Points earned per component, so the UI can show the arithmetic rather
      // than restating the weights and drifting out of sync with them.
      weights: { ...WEIGHTS },
      contributions: {
        skills: round1(WEIGHTS.skills * coverage),
        seniority: round1(WEIGHTS.seniority * seniorityFit),
        domain: round1(WEIGHTS.domain * domainFit)
      },
      blockerFactor: blockers.length ? BLOCKER_FACTOR : 1
    }
  };
}

/** A short sentence derived from the same numbers that produced the score. */
function explain(d) {
  const parts = [];

  if (d.blockers.length) parts.push(`blocked by ${d.blockers.join(" and ")}`);

  if (d.lowSignal) {
    parts.push("no recognised technologies in the posting, so this score is low-confidence");
  } else if (d.demandCount) {
    parts.push(`matches ${d.matchCount} of ${d.demandCount} technologies named in the posting`);
  }

  if (d.internship) {
    parts.push("internship, so no years requirement applies");
  } else if (d.requiredYears !== null && d.requiredYears > d.candidateYears) {
    parts.push(`asks ${d.requiredYears}+ years against your ${d.candidateYears}`);
  } else if (d.requiredYears !== null) {
    parts.push(`experience requirement of ${d.requiredYears} years is met`);
  }

  if (d.level.label !== "unspecified" && d.level.factor < 1) {
    parts.push(`${d.level.label} title is a stretch`);
  }

  if (d.domainHits.length) parts.push(`domain overlap on ${d.domainHits.slice(0, 3).join(", ")}`);

  const gaps = d.missing.slice(0, 4);
  if (gaps.length) parts.push(`gaps: ${gaps.join(", ")}`);

  const sentence = parts.join("; ");
  return sentence ? `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.` : "No signal found in the posting.";
}

/* ------------------------------------------------------------------ helpers */

/** Collapse to lowercase, keeping the punctuation that lives inside tech names. */
function normalize(text) {
  return ` ${String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9+#./ -]+/g, " ")
    // Keep the dot inside names like node.js, but drop sentence-ending dots --
    // otherwise "CI/CD with GitHub Actions." never matches "github actions".
    .replace(/\.(?![a-z0-9])/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

/** Whole-term containment against the normalized haystack. */
function hasTerm(haystack, term) {
  const t = String(term).trim();
  return t.length > 1 && haystack.includes(` ${t} `);
}

/**
 * Does the profile claim this technology?
 *
 * Exact match first, then whole-word containment inside a compound entry, so
 * "medallion (bronze/silver/gold) modeling" answers for "medallion" and
 * "SCD Type 1/2" answers for "scd" without having to enumerate every alias.
 */
function owns(ownedTerms, term) {
  if (ownedTerms.has(term)) return true;
  const needle = ` ${term} `;
  for (const candidate of ownedTerms) {
    if (` ${candidate} `.includes(needle)) return true;
  }
  return false;
}

/**
 * Every term the profile can claim: skill entries plus the tech tags on each
 * role and project, expanded so "PySpark/Spark" and "AWS (S3, Glue, ...)"
 * contribute their individual technologies.
 */
function profileTerms(profile) {
  const terms = new Set();
  const take = (value) => expand(value).forEach((t) => terms.add(t));

  Object.values(profile.skills || {}).flat().forEach(take);
  (profile.experience || []).forEach((role) => (role.tech || []).forEach(take));
  (profile.projects || []).forEach((p) => (p.tech || []).forEach(take));

  return terms;
}

/** "AWS (S3, Glue)" -> aws, s3, glue.  "PySpark/Spark" -> pyspark, spark. */
function expand(skill) {
  const out = new Set();
  const raw = String(skill ?? "");

  const add = (value) => {
    const t = normalize(value).trim();
    if (t.length > 1) out.add(t);
    // "SCD Type 1/2" should also answer to "scd type"; "Python 3" to "python".
    const stripped = t.replace(/[\s/]*\d[\d./]*$/, "").trim();
    if (stripped.length > 1 && stripped !== t) out.add(stripped);
  };

  const parenthetical = raw.match(/\(([^)]*)\)/);
  const base = raw.replace(/\([^)]*\)/g, " ");

  add(base);
  base.split("/").forEach(add);
  if (parenthetical) parenthetical[1].split(",").forEach(add);

  return [...out];
}

/**
 * Smallest stated years-of-experience REQUIREMENT.
 *
 * Matching any "N years" anywhere reads company boilerplate as a requirement.
 * A posting bragging it had "been profitable for over 15 years" was scored as
 * demanding 15 years, which zeroed the seniority component and flipped the
 * verdict on an internship. A match must therefore sit in requirement context:
 * followed by "experience", or by of/in/with plus what the experience is in, or
 * introduced by minimum / at least / requires.
 */
const YEARS_RANGE = String.raw`(\d{1,2})\s*\+?\s*(?:(?:-|to|–)\s*\d{1,2}\s*\+?)?\s*years?(?:['’]s?)?`;

/**
 * "6 years in data engineering" is a requirement; "10 years in business" is the
 * company describing itself. Both read as "years in X", so the few nouns that
 * only ever follow a company-age boast are excluded explicitly.
 */
const COMPANY_AGE_NOUNS = String.raw`(?!business\b|operations?\b|existence\b|service\b|profitability\b|the\s+market\b)`;

const YEARS_PATTERNS = [
  new RegExp(`${YEARS_RANGE}\\s+(?:of|in|with)\\s+${COMPANY_AGE_NOUNS}`, "gi"),
  new RegExp(`${YEARS_RANGE}\\s+experience`, "gi"),
  new RegExp(String.raw`(?:minimum(?:\s+of)?|at\s+least|requires?)\s+(\d{1,2})\s*\+?\s*years?`, "gi")
];

/**
 * Internships do not carry a years requirement, whatever numbers appear in the
 * posting. Scoring one on years punishes the candidate for being over-qualified.
 */
const INTERNSHIP =
  /\bintern\b|\binternship\b|\bco[\s-]?op\b|\bcurrently pursuing\b|\bpursuing a (?:bachelor|master)/i;

function yearsRequired(text) {
  const source = String(text ?? "");
  if (INTERNSHIP.test(source)) return null;

  const values = [];
  for (const pattern of YEARS_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > 0 && n <= 25) values.push(n);
    }
  }

  return values.length ? Math.min(...values) : null;
}

function seniorityLevel(text) {
  const t = String(text ?? "");
  if (/\b(principal|staff|director|head of|vp|vice president|architect)\b/i.test(t)) {
    return { label: "principal/staff", factor: 0.4 };
  }
  if (/\b(lead|manager)\b/i.test(t)) return { label: "lead", factor: 0.6 };
  if (/\bsenior\b|\bsr\.?\b/i.test(t)) return { label: "senior", factor: 0.85 };
  if (/\b(junior|jr\.?|entry[- ]level|new grad|graduate|intern)\b/i.test(t)) {
    return { label: "junior", factor: 1 };
  }
  return { label: "unspecified", factor: 1 };
}

const clamp = (n) => Math.max(0, Math.min(100, n));
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const numberOr = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
