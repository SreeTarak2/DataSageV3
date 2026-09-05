{
  "content": "# Data‑quality AI and agentic features (Monte Carlo, Bigeye, Soda, Great Expectations, Databricks, dbt): vendor claims vs practitioner evidence\n\nExecutive summary  \nVendors broadly claim AI/agentic features that automate anomaly detection, reduce alert noise, label root cause/semantic issues, and — in some cases — propose or perform repairs; they frame these features as large reductions in investigation time and operational toil. Practitioners confirm value in detection and lineage but consistently report gaps: noisy alerts at scale, brittle semantic attribution, limited or immature automated repair, nontrivial deployment complexity, and cost/skill requirements that shift rather than eliminate toil. Where vendors quantify impact (MTTR reductions, false‑positive improvements) those numbers are vendor‑reported and have limited independent corroboration in public practitioner sources. The sections below synthesize vendor claims and practitioner evidence for the specific dimensions requested. Sources are cited per paragraph.\n\n## Vendor-by-vendor synthesis\n\n### Monte Carlo — claims\nMonte Carlo advertises an “AI observability” platform with AI‑powered anomaly detection, automated root‑cause analysis, end‑to‑end lineage, and agent observability for model outputs; marketing and docs say automated root‑cause reduces investigation time substantially (up to ~80% data‑downtime reduction cited in vendor materials) and that a Tuning Agent analyzes monitors to reduce alert noise via recommended configuration changes [1], [3]. Monte Carlo also emphasizes Git/PR correlations and integrations (Databricks, GitLab, dbt) to surface code‑related causes [1], [39].\n\nMonte Carlo — practitioner evidence and gaps  \nPractitioner sources show strong uptake but also pushback on cost and readiness: G2 ratings are positive overall, yet practitioners on Reddit and Hacker News note Monte Carlo can be expensive and oriented toward technically mature teams (comments: “too expensive and not ready for use by non‑technical users”; “intro video assumes a team already has dbt infrastructure”) [5], [6], [7]. Independent practitioner evidence of the advertised 80% MTTR reductions or precise false‑positive/recall rates is not present in the public findings, creating an evidence gap on real‑world detection precision and repair success. [1], [3], [5], [6], [7]\n\n### Bigeye — claims\nBigeye positions a proprietary anomaly engine that learns per‑metric behaviors, adapts to seasonality, and runs multiple models per attribute; it provides automated lineage from query history, impact analysis, and “AI‑recommended” resolutions and preventions to shorten MTTR and reduce recurring issues. It also exposes agent access (MCP server) for AI agents to query lineage, monitors, and profiles under existing permission models [8], [9], [10], [11].\n\nBigeye — practitioner evidence and gaps  \nPractitioner reviews and analyst commentary describe Bigeye as enterprise‑focused with a steeper learning curve and implicit assumptions about infrastructure maturity; customers report faster detection in case examples (Udacity reported detection time down to <24 hours) but independent precision/recall or false‑positive rates are not provided in practitioner sources [12], [13], [8], [9], [11]. Sifflet’s review notes rollback/version features and alignment with staging/production but also warns the platform can overwhelm less mature teams [13]. Public evidence of automated repair success/failure rates or governance controls is missing.\n\n### Soda — claims\nSoda markets Soda AI and “SodaGPT” features: record‑level anomaly detection, high‑precision algorithms (vendor claim: 70% fewer false positives versus Facebook Prophet), a chat/autopilot/coprocessor experience, and in‑warehouse diagnostics with human‑in‑the‑loop approvals; docs assert source data is not sent to external model providers by default and that diagnostics remain in customer storage [14], [16].\n\nSoda — practitioner evidence and gaps  \nPractitioners praise Soda Core’s SQL‑first, open‑source tooling and Git‑centric checks; reviews cite easy CLI and integration with dbt/Airflow but characterize AI‑assisted anomaly detection/classification as “still evolving” [18], [36], [14]. Public evidence does include the vendor’s 70%‑fewer‑false‑positives claim, but independent practitioner metrics or broad field studies confirming that level are not present in the findings. Evidence about automated repairs is limited; Soda emphasizes extraction of non‑compliant rows and PR notifications but not fully automated in‑place fixes in practitioner reports [19], [35].\n\n### Great Expectations (GX) — claims\nGreat Expectations (GX Cloud / ExpectAI) emphasizes human‑readable Expectations, automated validation of training and inference data, governance/audit trails, and an ExpectAI feature that can generate Expectations from profiling plus business context and run within agent deployments with credentials managed by the customer [20], [21], [22], [23].\n\nGreat Expectations — practitioner evidence and gaps  \nPractitioner sentiment is strongly positive on documentation, ease of use, and use‑in‑CI/CD (GitHub Action). Public community usage and GitHub activity are substantial, and case studies show GX used successfully for typical data‑quality checks at scale [24], [37], [38]. However, evidence of AI‑driven semantic attribution accuracy, automated repair, or measured MTTR/precision improvements from ExpectAI is not provided in the findings — ExpectAI is described as generating Expectations but no practitioner‑reported metrics on false positives, repair success, or toil reduction are present.\n\n### Databricks — claims\nDatabricks’ Lakehouse Monitoring / Unity Catalog Data Quality Monitoring offers one‑click scalable monitoring, anomaly detection, data profiling, and automated prioritization of important tables; recent release notes add UI alerts for anomaly detection and a Supervisor Agent capability for long‑running tasks; a vendor case (DataAI Summit) cites a 60–70% MTTR reduction using Databricks SQL and AI functions [25], [26], [27], [28].\n\nDatabricks — practitioner evidence and gaps  \nVendor materials include specific MTTR reductions in a customer session, but independent practitioner corroboration in public forums is not shown in the provided evidence. Databricks’ agent features and one‑click monitoring aim to reduce setup toil, but public practitioner critique or measured alert noise/false‑positive rates is absent from the findings.\n\n### dbt (and dbt ecosystem) — claims/primitives\ndbt ecosystem contributions include dbt Copilot (AI assistant) and community/third‑party packages that run anomaly detection as native dbt tests (elementary’s dbt‑data‑reliability). dbt’s positioning is more toward workflow productivity, metadata and lineage exposure, and embedding quality checks in transforms rather than autonomous repairs [29], [30], [31].\n\ndbt — practitioner evidence and gaps  \nPublic findings show dbt is evolving agentic assistants (Copilot) and that anomaly detection can be integrated via packages, but there is no evidence in the findings of robust, field‑validated automated repair workflows or quantified reductions in alert noise caused by dbt‑native AI features.\n\n## Cross‑vendor comparison (high‑level)\n- Detection: vendors claim adaptive anomaly detection and per‑metric modeling (Bigeye, Monte Carlo, Soda, Databricks); Great Expectations emphasizes rule/Expectation‑based detection; dbt relies on tests and packages. Concrete precision/recall metrics are sparse in practitioner evidence; Soda provides a vendor claim of “70% fewer false positives” versus Prophet but independent verification is absent [14], [8], [20], [29].  \n- Alert noise and triage: vendors provide tuning agents, suggested configurations, impact‑based prioritization, and integrations into catalogs/BI to reduce noise; practitioners report improvements but call out persistent noise at scale and nontrivial triage overhead, especially for less mature teams [3], [10], [13], [6].  \n- Semantic attribution/root cause: lineage + PR/Git correlation features are common (Monte Carlo, Bigeye, dbt/Databricks integrations); practitioners value lineage but find semantic labels and root‑cause labeling can be brittle or dbt‑centric and dependent on integration completeness [1], [9], [39], [7].  \n- Automated repair: most vendors offer suggested fixes or preventions; fully autonomous “auto‑fix” is not well evidenced in practitioner sources — vendor materials emphasize recommendations and human‑in‑the‑loop controls (Soda, Great Expectations) [16], [22], [10].  \n- Operational toil/MTTR: vendors claim large MTTR reductions (Monte Carlo ~80%, Databricks 60–70% in a case), but public practitioner corroboration and independent metrics are limited; practitioners consistently report that toil often shifts (e.g., setup, alerts tuning, infrastructure/workflow integration) rather than disappearing [1], [27], [5], [13].\n\n## Prioritized real‑world gaps and common practitioner criticisms\n1. Lack of independently validated precision/recall and false‑positive/false‑negative rates across realistic workloads (most numbers are vendor claims). Evidence gap.  \n2. Alert noise persists at scale; tuning is required and often manual for teams without mature infra [3], [13].  \n3. Semantic attribution and root‑cause labels depend on integration depth and can be dbt/Databricks‑centric; practitioners warn of brittle mappings [9], [7].  \n4. Automated repair is mostly “suggest and extract” with human approval; fully safe auto‑fixes with rollback/governance evidence is missing [16], [19], [22].  \n5. Cost, complexity, and skill requirements shift toil to configuration, monitoring, and policy governance rather than eliminate it — commonly reported by reviewers [6], [13].\n\n## Recommended follow‑up evidence / interviews\n- Independent benchmark studies reporting precision/recall and FPR/FNR for representative enterprise datasets and streaming loads. (Missing in current findings.)  \n- Practitioner interviews focused on concrete MTTR before/after adoption with raw numbers and workflow descriptions (to validate claimed 60–80% reductions). (Missing independent corroboration.)  \n- Post‑mortem or GitHub/Slack threads showing examples of automated repairs that succeeded/failed, including rollback and audit trails. (Missing.)  \n- Controlled case studies from non‑dbt/non‑Databricks environments to test vendor claims of universal applicability. (Practitioners report vendor products often assume dbt/modern stack.) [7], [13]\n\n## Evidence gaps (explicit)\n- No independent, practitioner‑reported precision/recall or FPR/FNR numbers across vendors (except vendor claim from Soda) [14].  \n- No public, practitioner‑verified statistics for automated repair success/failure rates or concrete rollback incidents.  \n- Limited published third‑party studies comparing MTTR or toil shifts longitudinally.\n\n## Conclusion\nVendors offer meaningful agentic and AI features—adaptive anomaly detection, lineage‑based attribution, monitor tuning, and suggestions for fixes. Practitioners validate improvements in visibility and faster detection in specific cases but consistently report remaining problems: alert noise at scale, brittle semantic labels tied to integrations, immature auto‑repair with limited governance evidence, and shifted rather than eliminated toil. Independent benchmarks and practitioner case studies focused on measurable detection performance, repair outcomes, and end‑to‑end MTTR are the missing evidence needed to confirm that these agentic features truly reduce operational toil rather than move it.\n\n## Works Cited\n[1] https://montecarlo.ai/blog-best-ai-observability-tools  \n[2] https://info.montecarlodata.com/resources/data-observability-overview-na  \n[3] https://docs.getmontecarlo.com/docs/tuning-agent  \n[4] https://techtarget.com/data-technologies/news/366612784/Monte-Carlo-aids-data-observability-with-root-cause-analysis  \n[5] https://g2.com/sellers/monte-carlo  \n[6] https://reddit.com/r/dataengineering/comments/11g7zpp/thoughts_on_monte_carlo_data_observability_company  \n[7] https://news.ycombinator.com/item?id=36758122  \n[8] https://bigeye.com/platform/anomaly-detection  \n[9] https://bigeye.com/blog/using-bigeye-data-lineage-for-actionable-root-cause-and-impact-analysis  \n[10] https://bigeye.com/platform/data-observability  \n[11] https://bigeye.com/blog/two-new-ways-to-get-answers-in-bigeye-for-people-and-ai-agents  \n[12] https://g2.com/sellers/bigeye  \n[13] https://siffletdata.com/blog/bigeye-review  \n[14] https://soda.io  \n[15] https://docs.soda.io/soda-documentation/soda-v3/collaborate  \n[16] https://docs.soda.io/soda-ai  \n[17] https://g2.com/sellers/soda  \n[18] https://siffletdata.com/blog/soda-review  \n[19] https://docs.soda.io/manage-issues  \n[20] https://greatexpectations.io/gx-cloud  \n[21] https://greatexpectations.io/data-quality-monitoring  \n[22] https://greatexpectations.io/blog/secure-ai-powered-data-quality-expectai-for-the-agent  \n[23] https://greatexpectations.io/blog/anomaly-detection-for-completeness  \n[24] https://g2.com/products/great-expectations/reviews  \n[25] https://databricks.com/product/machine-learning/lakehouse-monitoring  \n[26] https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-quality-monitoring  \n[27] https://docs.databricks.com/aws/en/release-notes/product/2026/march  \n[28] https://databricks.com/dataaisummit/session/operating-databricks-enterprise-scale-60-70-mttr-reduction-through-sql  \n[29] https://github.com/elementary-data/dbt-data-reliability  \n[30] https://getdbt.com/blog/dbt-labs-unveils-ai-innovations-and-new-features-to-improve-collaboration-and-multi-platform  \n[31] https://techtarget.com/data-technologies/news/366585311/DBT-Labs-unveils-AI-assistant-more-tools-to-transform-data  \n[35] https://github.com/sodadata/soda-github-action  \n[36] https://news.ycombinator.com/item?id=31907195  \n[37] https://github.com/Great-Expectations-Data  \n[38] https://github.blog/enterprise-software/ci-cd/keeping-your-data-pipelines-healthy-with-the-great-expectations-github-action  \n[39] https://montecarlo.ai/blog-github-integration",
  "sources": [
    {
      "url": "https://montecarlo.ai/blog-best-ai-observability-tools",
      "title": "The 18 Best AI Observability Tools In Sep 2026",
      "favicon": "https://montecarlo.ai/favicon.ico"
    },
    {
      "url": "https://info.montecarlodata.com/resources/data-observability-overview-na",
      "title": "Monte Carlo | Data + AI Observability Overview",
      "favicon": null
    },
    {
      "url": "https://docs.getmontecarlo.com/docs/tuning-agent",
      "title": "Tuning agent - Monte Carlo",
      "favicon": "https://files.readme.io/5ae79ed-small-apple-touch-icon.png"
    },
    {
      "url": "https://www.techtarget.com/data-technologies/news/366612784/Monte-Carlo-aids-data-observability-with-root-cause-analysis",
      "title": "Monte Carlo aids data observability with root cause analysis | TechTarget",
      "favicon": "https://www.techtarget.com/favicon.ico"
    },
    {
      "url": "https://www.bigeye.com/platform/anomaly-detection",
      "title": "Anomaly Detection Tool for Enterprise Data Teams | Bigeye",
      "favicon": "https://cdn.prod.website-files.com/64b205c9041f2a26ac7cb23f/64b572b9bb1169138c45f110_webclip.svg"
    },
    {
      "url": "https://www.bigeye.com/blog/using-bigeye-data-lineage-for-actionable-root-cause-and-impact-analysis",
      "title": "Using Bigeye data lineage for actionable root cause and ...",
      "favicon": "https://cdn.prod.website-files.com/64b205c9041f2a26ac7cb23f/64b572b9bb1169138c45f110_webclip.svg"
    },
    {
      "url": "https://www.bigeye.com/platform/data-observability",
      "title": "Data Observability: Automated Monitoring & Lineage | Bigeye",
      "favicon": "https://cdn.prod.website-files.com/64b205c9041f2a26ac7cb23f/64b572b9bb1169138c45f110_webclip.svg"
    },
    {
      "url": "https://soda.io",
      "title": "Soda Data Quality",
      "favicon": "https://cdn.prod.website-files.com/5cdb255abc2719f0c11a46e8/63dc17ba3b52961b4a9a8de0_apple-touch-icon.png"
    },
    {
      "url": "https://docs.soda.io/soda-documentation/soda-v3/collaborate",
      "title": "Organize results, set alerts, investigate issues | Soda v3 | Documentation",
      "favicon": "https://docs.soda.io/~gitbook/image?url=https%3A%2F%2F4177197818-files.gitbook.io%2F%7E%2Ffiles%2Fv0%2Fb%2Fgitbook-x-prod.appspot.com%2Fo%2Forganizations%252Fig9n9VJPAFRSFLtZKVB2%252Fsites%252Fsite_40bpM%252Ficon%252FvQqMxx27n1mwBzBO6cE0%252FLil%2520logo%284%29.png%3Falt%3Dmedia%26token%3D3ae93345-73e6-4324-abe7-50687e2a3c7a&width=48&height=48&sign=43c5ab3e&sv=2"
    },
    {
      "url": "https://www.databricks.com/product/machine-learning/lakehouse-monitoring",
      "title": "Data Quality Monitoring | Databricks",
      "favicon": "https://www.databricks.com/en-website-assets/icons/icon-144x144.png?v=c9b9916c3b27dc51866c46b79a6e9b88"
    },
    {
      "url": "https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-quality-monitoring",
      "title": "Data quality monitoring | Databricks on AWS",
      "favicon": "https://docs.databricks.com/aws/en/favicon.ico"
    },
    {
      "url": "https://github.com/elementary-data/dbt-data-reliability",
      "title": "elementary-data/dbt-data-reliability: This dbt package ...",
      "favicon": "https://github.githubassets.com/favicons/favicon.svg"
    },
    {
      "url": "https://greatexpectations.io/gx-cloud",
      "title": "GX Cloud for Data Quality & Governance | Great Expectations • Great Expectations",
      "favicon": "https://greatexpectations.io/icons/icon-144x144.png?v=62b42a6c11e70607aa006eb9abc523ed"
    },
    {
      "url": "https://greatexpectations.io/data-quality-monitoring",
      "title": "Data Quality Monitoring Platform | Great Expectations • Great Expectations",
      "favicon": "https://greatexpectations.io/icons/icon-144x144.png?v=62b42a6c11e70607aa006eb9abc523ed"
    },
    {
      "url": "https://greatexpectations.io/blog/anomaly-detection-for-completeness",
      "title": "Anomaly detection for Completeness is now available in GX Cloud • Great Expectations",
      "favicon": "https://greatexpectations.io/icons/icon-144x144.png?v=62b42a6c11e70607aa006eb9abc523ed"
    },
    {
      "url": "https://greatexpectations.io/blog/secure-ai-powered-data-quality-expectai-for-the-agent",
      "title": "Secure AI Data Quality for Agent Deployments with ExpectAI • Great Expectations",
      "favicon": "https://greatexpectations.io/icons/icon-144x144.png?v=62b42a6c11e70607aa006eb9abc523ed"
    },
    {
      "url": "https://docs.soda.io/soda-ai",
      "title": "Soda AI | Documentation",
      "favicon": "https://docs.soda.io/~gitbook/image?url=https%3A%2F%2F4177197818-files.gitbook.io%2F%7E%2Ffiles%2Fv0%2Fb%2Fgitbook-x-prod.appspot.com%2Fo%2Forganizations%252Fig9n9VJPAFRSFLtZKVB2%252Fsites%252Fsite_40bpM%252Ficon%252FvQqMxx27n1mwBzBO6cE0%252FLil%2520logo%284%29.png%3Falt%3Dmedia%26token%3D3ae93345-73e6-4324-abe7-50687e2a3c7a&width=48&height=48&sign=43c5ab3e&sv=2"
    },
    {
      "url": "https://www.databricks.com/dataaisummit/session/operating-databricks-enterprise-scale-60-70-mttr-reduction-through-sql",
      "title": "Operating Databricks at Enterprise Scale: 60–70% MTTR Reduction Through SQL & AI Functions | Databricks",
      "favicon": "https://www.databricks.com/en-website-assets/icons/icon-144x144.png?v=c9b9916c3b27dc51866c46b79a6e9b88"
    },
    {
      "url": "https://docs.databricks.com/aws/en/release-notes/product/2026/march",
      "title": "March 2026 | Databricks on AWS",
      "favicon": "https://docs.databricks.com/aws/en/favicon.ico"
    },
    {
      "url": "https://www.getdbt.com/blog/dbt-labs-unveils-ai-innovations-and-new-features-to-improve-collaboration-and-multi-platform",
      "title": "dbt Labs Unveils AI Innovations and New Features to Improve Collaboration and Multi-platform Analytics | dbt Labs",
      "favicon": "https://www.getdbt.com/img/site-meta/apple-touch-icon.png"
    },
    {
      "url": "https://www.techtarget.com/data-technologies/news/366585311/DBT-Labs-unveils-AI-assistant-more-tools-to-transform-data",
      "title": "DBT Labs unveils AI assistant, more tools to transform data | TechTarget",
      "favicon": "https://www.techtarget.com/favicon.ico"
    },
    {
      "url": "https://www.g2.com/sellers/monte-carlo",
      "title": "Monte Carlo Products | Read 546 Reviews on G2",
      "favicon": "https://www.g2.com/assets/g2-logo-144x144-e110dc1d6e9e9b428cdf58c8a1bf508ea960a6d52c520312f89f6a0ac4957709.png"
    },
    {
      "url": "https://www.reddit.com/r/dataengineering/comments/11g7zpp/thoughts_on_monte_carlo_data_observability_company",
      "title": "Thoughts on Monte Carlo (data observability company)? - Reddit",
      "favicon": "https://www.redditstatic.com/shreddit/assets/favicon/152x152.png"
    },
    {
      "url": "https://news.ycombinator.com/item?id=36758122",
      "title": "Launch HN: Grai (YC S22) – Open-Source Data Observability Platform | Hacker News",
      "favicon": "https://news.ycombinator.com/y18.svg"
    },
    {
      "url": "https://montecarlo.ai/blog-github-integration",
      "title": "How Monte Carlo's New GitHub Integration Helps Data Teams ...",
      "favicon": "https://montecarlo.ai/favicon.ico"
    },
    {
      "url": "https://www.g2.com/sellers/bigeye",
      "title": "Bigeye Products | Read 22 Reviews on G2",
      "favicon": "https://www.g2.com/assets/g2-logo-144x144-e110dc1d6e9e9b428cdf58c8a1bf508ea960a6d52c520312f89f6a0ac4957709.png"
    },
    {
      "url": "https://www.siffletdata.com/blog/bigeye-review",
      "title": "Full Bigeye Review 2025",
      "favicon": "https://cdn.prod.website-files.com/6745ca418d70ad1c8e2b8442/67587d1e85e9bdcaeaf5418d_sifflet-webflip.png"
    },
    {
      "url": "https://www.bigeye.com/blog/two-new-ways-to-get-answers-in-bigeye-for-people-and-ai-agents",
      "title": "Two new ways to get answers in Bigeye, for people and AI agents | Bigeye",
      "favicon": "https://cdn.prod.website-files.com/64b205c9041f2a26ac7cb23f/64b572b9bb1169138c45f110_webclip.svg"
    },
    {
      "url": "https://www.siffletdata.com/blog/soda-review",
      "title": "Soda Review: Is Declarative Data Quality Real Observability?",
      "favicon": "https://cdn.prod.website-files.com/6745ca418d70ad1c8e2b8442/67587d1e85e9bdcaeaf5418d_sifflet-webflip.png"
    },
    {
      "url": "https://www.g2.com/sellers/soda",
      "title": "Soda Products | Read 55 Reviews on G2",
      "favicon": "https://www.g2.com/assets/g2-logo-144x144-e110dc1d6e9e9b428cdf58c8a1bf508ea960a6d52c520312f89f6a0ac4957709.png"
    },
    {
      "url": "https://news.ycombinator.com/item?id=31907195",
      "title": "Show HN: Soda Core is now GA – Test data like you would test your code | Hacker News",
      "favicon": "https://news.ycombinator.com/y18.svg"
    },
    {
      "url": "https://docs.soda.io/manage-issues",
      "title": "Manage data quality issues | Documentation",
      "favicon": "https://docs.soda.io/~gitbook/image?url=https%3A%2F%2F4177197818-files.gitbook.io%2F%7E%2Ffiles%2Fv0%2Fb%2Fgitbook-x-prod.appspot.com%2Fo%2Forganizations%252Fig9n9VJPAFRSFLtZKVB2%252Fsites%252Fsite_40bpM%252Ficon%252FvQqMxx27n1mwBzBO6cE0%252FLil%2520logo%284%29.png%3Falt%3Dmedia%26token%3D3ae93345-73e6-4324-abe7-50687e2a3c7a&width=48&height=48&sign=43c5ab3e&sv=2"
    },
    {
      "url": "https://github.com/sodadata/soda-github-action",
      "title": "GitHub - sodadata/soda-github-action: :zap: Prevent downstream data quality issues by integrating the Soda Library into your CI/CD pipeline. · GitHub",
      "favicon": "https://github.githubassets.com/favicons/favicon.svg"
    },
    {
      "url": "https://www.g2.com/products/great-expectations/reviews",
      "title": "Great Expectations Reviews & Product Details",
      "favicon": "https://www.g2.com/assets/g2-logo-144x144-e110dc1d6e9e9b428cdf58c8a1bf508ea960a6d52c520312f89f6a0ac4957709.png"
    },
    {
      "url": "https://github.com/Great-Expectations-Data",
      "title": "Great Expectations Data - Data Quality Validation Framework for Pytho · GitHub",
      "favicon": "https://github.githubassets.com/favicons/favicon.svg"
    },
    {
      "url": "https://github.blog/enterprise-software/ci-cd/keeping-your-data-pipelines-healthy-with-the-great-expectations-github-action",
      "title": "Keeping your data pipelines healthy with the Great Expectations GitHub Action - The GitHub Blog",
      "favicon": "https://github.blog/wp-content/uploads/2019/01/cropped-github-favicon-512.png?fit=180%2C180"
    }
  ],
  "status": "completed",
  "created_at": "2026-09-05T07:21:56.168722+00:00",
  "response_time": 232.71,
  "request_id": "564a7f64-0970-43a6-a2d1-5c90f612c940"
}
