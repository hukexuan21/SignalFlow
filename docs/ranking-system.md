# Ranking and event matching · rules-1.1

The source of truth is [ranking.py](../backend/ranking.py). Scores describe observed signals. A strong score does not establish that a claim is true. The stored confidence is an evidence-coverage heuristic without probability calibration.

|Dimension|Default|Observed features|
|---|---:|---|
|Source|20|Publisher feed 1.00, repository metadata 0.80, paper or release 0.88, DEV 0.68, HN 0.55, other RSS 0.45. Manual channel unknown|
|Originality|20|Direct publishing channel, byline, article type. HN submitters are not assumed to be article authors|
|Actionability|20|Project maintenance, SPDX and language, paper and business evidence cues, announcement details, tutorial steps|
|Density|15|Excerpt length, data and tag cues|
|Fit|15|Keyword matches, preferred author or institution, feedback adjustment|
|Freshness|5|Exponential half-life of 3 days for official announcements, 30 for repository pushes, 10 for others|
|Community|5|Logarithmic engagement proxy using reported stars and forks or reactions and comments|

Each bounded factor is multiplied by its configured weight and rounded to one decimal. Missing values stay null and contribute zero. Subtract documented penalties, floor at zero, round to an integer. Grade cutoffs S 90, A 80, B 70, C 60, D below 60. Manual overrides change the displayed grade, preserving computed scores. Rule versions and changes are stored in scores, manual events in activity, external analysis in analyses. No automatic model grade is generated.

Penalty cues include clickbait −6, marketing −8 for each distinct signal family (maximum −24), hyperbole −6, repeated punctuation −4, manual channel −4, repost candidate −4, missing research/business cues −4, missing tutorial step cues −3 and weak English title/excerpt overlap −3. These language-dependent estimates need human review.

Confidence multiplies the observed weight sum by 0.65 + 0.35 × min(1, excerpt length / 450). Manual records receive a further multiplier of 0.75. Short entries, including HN links, are often under-ranked. Browse Discover to include them. Positive usefulness and project adoption add category preference signals. Negative usefulness subtracts one. The learned adjustment is limited to ±5 signals with a 0.07 multiplier. Disabling learning ignores the saved signals.

Repeated action/evidence tokens count once. A number needs context such as a percentage or unit. A repository listing does not establish reproducibility. Its originality factor is 0.90 and actionability from metadata is capped at 0.75. Repository push times are not commit dates.

Daily picks require a minimum score of 70, use local arrival date, and keep one record per source. The default stream has a 60-point floor, skips likely promotions and flagged mirrors, adds a recency ordering bonus and discounts read items. It prefers at most two per source in the first ten when alternatives exist. One slot can surface a DEV record with an excerpt, at least 65 points and at most ten reactions. The saved and unread tabs bypass this threshold. The 20-minute view proposes up to three records, not an estimate of reading duration. Briefs use 80. Author ranking divides the selected match count by sample count plus five. The seven-day review counts items collected in the period using their current state.

## Similarity

Canonical links remove tracking parameters and fragments. A SHA-256 fingerprint on normalized substantial excerpts plus equal normalized titles can coalesce mirrors. Alias URLs and source names stay in refs. Other matches retain their own records.

The event pass uses separate TF-IDF vectors with cosine similarity on title and body, including Chinese bigrams. It requires two shared title terms and at least five terms in each body. Both 0.48 title and 0.38 body similarity and a date gap within 21 days are required for automatic grouping. Pairs from 0.28 and 0.18 may be suggested. Conflicting numeric titles and programming-platform terms block automatic merges. Chinese/English titles with matching distinctive Latin names and dotted releases may be suggested only, without a semantic similarity claim. No title-only permanent merging or independent-evidence counting is performed. Manual splits lock records. Missing dates use collection dates for the comparison window only. The current algorithm has no labeled real-world accuracy estimate.
