# Feature scope

| Area                                                                | Local preview                                                                                                                                     |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Investor questionnaire, scoring and construction policy             | Retained from the existing engine; separate profile per project                                                                                   |
| New portfolio wizard and actual generation                          | Retained, including current constraints, validation, retries and rejection of unsavable proposals                                                 |
| Whole shares, FX, realized weights and residual cash                | Retained                                                                                                                                          |
| User-directed all-equity flow                                       | Retained, including acknowledgement and compatibility checks                                                                                      |
| Portfolio import                                                    | ISIN/manual, CSV/text/PDF, review, as-imported and improved proposal flows retained                                                               |
| Geographic/sector allocation, factors, X-Ray, liquidity, volatility | Retained; provider coverage is displayed rather than fabricated                                                                                   |
| Historical simulation/performance                                   | Retained; not a brokerage transaction ledger                                                                                                      |
| Product charges                                                     | Existing calculation/normalization retained; fund metrics fetched with the installation’s own EODHD account                                       |
| Contributions, guided adaptation, direct changes, rebalance         | Retained, including draft/apply validation                                                                                                        |
| Portfolio explanation chat                                          | Retained; Academy/advisor redirects removed                                                                                                       |
| Comparisons and revision history                                    | Added locally: proposal weights side by side, prior result retained on applied modifications                                                      |
| Universe                                                            | Original 168-instrument selection, 35-category taxonomy, memberships and canonical preference tags; file import/export and local metadata refresh |
| Projects                                                            | Local single-operator contexts, each with separate investor profile, portfolios and universe                                                      |
| User plans/trials                                                   | No paid feature gates in the local edition; technical portfolio ceiling is 10,000 per project                                                     |
| Academy, advisor requests, brokers, affiliation, ads                | Excluded from the local product                                                                                                                   |
| Editorial/news/community and scheduled macro reports                | Excluded; generation does not depend on a central refresh job                                                                                     |
| Avatar/voice onboarding                                             | Excluded from this distribution; ordinary wizard retained                                                                                         |
| Full universe editor                                                | Phase two: adapt existing manager to the same package/repository contract                                                                         |
| Enterprise concurrency/roles/central audit                          | Future dedicated server deployment; not implied by multiple local projects                                                                        |
| Mobile                                                              | Future runtime; current interface is responsive, but no native mobile package is claimed                                                          |
| Signed installation and actual auto-update                          | Release infrastructure must be completed and exercised before a stable signed release                                                             |

OpenAI is the implemented LLM provider in this preview. The model is configurable; support for another vendor requires an adapter and compatibility tests, not merely pasting a different key.
