# Navigation guide

` "Fix DateTime.fromFormat accepting invalid 12-hour values" `

Partial map. Inspect source before editing. Check behavior with and without optional inputs.

- entry ` "DateTime.fromFormat" ` · ` "src/datetime.js" ` L993–1010
- call ` "parseFromTokens" ` · ` "src/impl/tokenParser.js" ` L487–490
- call ` "explainFromTokens" ` · ` "src/impl/tokenParser.js" ` L482–485
- call ` "TokenParser.explainFromTokens" ` · ` "src/impl/tokenParser.js" ` L447–471
- call ` "dateTimeFromMatches" ` · ` "src/impl/tokenParser.js" ` L319–397
- test ` "test" ` · ` "test/datetime/tokenParse.test.js" ` L157–166
- test ` "test" ` · ` "test/datetime/tokenParse.test.js" ` L505–514
- test ` "test" ` · ` "test/datetime/tokenParse.test.js" ` L47–71
- call ` "parseDataToDateTime" ` · ` "src/datetime.js" ` L192–207
- call ` "DateTime.fromObject" ` · ` "src/datetime.js" ` L804–914
- call ` "hasInvalidGregorianData" ` · ` "src/impl/conversions.js" ` L175–187
- call ` "daysInMonth" ` · ` "src/impl/util.js" ` L192–201
- call ` "hasInvalidTimeData" ` · ` "src/impl/conversions.js" ` L189–207
- call ` "DateTime.invalid" ` · ` "src/datetime.js" ` L1051–1063
- call ` "Invalid.constructor" ` · ` "src/impl/invalid.js" ` L2–5
- call ` "InvalidDateTimeError.constructor" ` · ` "src/errors.js" ` L12–14
- call ` "usesLocalWeekValues" ` · ` "src/impl/conversions.js" ` L117–144
- call ` "hasInvalidWeekData" ` · ` "src/impl/conversions.js" ` L146–162
