# Paystub Business Rules

This document summarizes the paystub math rules implemented in `validators/business_rule_paystubs.py` for:

- `gross_earnings_period_rule`
- `gross_earnings_ytd_rule`
- `net_earnings_rule`
- `net_earnings_ytd_rule`

The rules run against the normalized paystub extraction shape under `extractedFields` or `extraction_json`. When the source is an IXP extraction result, `coerce_ixp_extraction_results()` maps IXP field groups and fields into that normalized shape before the rules are evaluated.

## Common IXP Mapping Behavior

IXP fields are matched by `FieldId` first and `FieldName` second. Matching is case-insensitive and ignores non-alphanumeric characters. For example, `Net pay`, `Net Pay`, and similar punctuation/case variants normalize to the same key.

IXP table groups are read from the parent field and its `.Body` component:

| Normalized section | IXP parent field group | IXP body field group |
| --- | --- | --- |
| `paystub` | `Paystub` | `Paystub.Body` |
| `paystubEarnings[]` | `Paystub > Earnings` | `Paystub > Earnings.Body` |
| `paystubDeductions[]` | `Paystub > Deductions` | `Paystub > Deductions.Body` |
| `paystubTaxes[]` | `Paystub > Taxes` | `Paystub > Taxes.Body` |
| `paystubAdjustments[]` | `Paystub > Adjustments` | `Paystub > Adjustments.Body` |

`Paystub > Federal Withholding`, `Paystub > State Withholding`, and `Paystub > Direct Deposit` are mapped elsewhere in the paystub extraction output, but they are not used by these four math rules.

Numeric values are cleaned with `clean_numeric_value()` before math evaluation:

- `None`, empty strings, and `n/a` become `None`.
- Strings are stripped to digits, decimal points, and minus signs before conversion to `float`.
- Missing line-item amounts are ignored in sums.
- Summary rows are skipped when their type label contains the word `total` or `totals`.
- Gross and net rules use `NET_AMOUNT_TOLERANCE = 0.01`; the rule passes only when the absolute delta is less than `0.01`.

## `gross_earnings_period_rule`

Purpose: validate that the current-period gross earnings summary equals the sum of current-period earnings rows.

### Associated IXP Fields

| Role | IXP group | IXP field IDs / aliases | Normalized field |
| --- | --- | --- | --- |
| Reported current gross total | `Paystub` / `Paystub.Body` | `Total Gross earnings this period`, `Total Gross Earnings This Period` | `paystub.totalGrossEarningsThisPeriod` |
| Earnings row label, used to skip total rows | `Paystub > Earnings` / `Paystub > Earnings.Body` | `Earnings type`, `Earning type`, `Type` | `paystubEarnings[].earningType` |
| Current earnings amount per row | `Paystub > Earnings` / `Paystub > Earnings.Body` | `Earnings this period`, `Current` | `paystubEarnings[].current` |

`Earnings rate` and `Earnings hours` are mapped into each earnings row, but this rule does not use them. They are used by the separate earnings row rate x hours validation.

### Math Evaluation

1. Compute `total_current` by summing `paystubEarnings[].current` for all non-summary earnings rows.
2. Read `gross_current` from `paystub.totalGrossEarningsThisPeriod`.
3. Pass when:

```text
gross_current is present
AND abs(total_current - gross_current) < 0.01
```

4. Fail when the gross summary is missing or the summed earnings rows differ from the summary by one cent or more.

Diagnostic delta is reported as:

```text
gross_current - total_current
```

## `gross_earnings_ytd_rule`

Purpose: validate that the year-to-date gross earnings summary equals the sum of year-to-date earnings rows when YTD gross context exists.

### Associated IXP Fields

| Role | IXP group | IXP field IDs / aliases | Normalized field |
| --- | --- | --- | --- |
| Reported YTD gross total | `Paystub` / `Paystub.Body` | `Total Gross earnings Year to Date`, `Total Gross Earnings Year to Date`, `Total Gross Earnings YTD` | `paystub.totalGrossEarningsYtd` |
| Earnings row label, used to skip total rows | `Paystub > Earnings` / `Paystub > Earnings.Body` | `Earnings type`, `Earning type`, `Type` | `paystubEarnings[].earningType` |
| YTD earnings amount per row | `Paystub > Earnings` / `Paystub > Earnings.Body` | `Gross earnings YTD`, `Earnings YTD`, `YTD` | `paystubEarnings[].ytd` |

### Math Evaluation

1. Compute `total_ytd` by summing `paystubEarnings[].ytd` for all non-summary earnings rows.
2. Read `gross_ytd` from `paystub.totalGrossEarningsYtd`.
3. Determine whether YTD context exists for this rule:

```text
gross_ytd is present OR any earnings row has ytd present
```

4. If no YTD context exists, the rule passes by default.
5. If YTD context exists, pass when:

```text
gross_ytd is present
AND abs(total_ytd - gross_ytd) < 0.01
```

6. Fail when YTD context exists but the YTD gross summary is missing, or when the summed YTD earnings rows differ from the summary by one cent or more.

Diagnostic delta is reported as:

```text
gross_ytd - total_ytd
```

## `net_earnings_rule`

Purpose: validate that current-period net pay reconciles against current-period gross earnings and the extracted deductions, taxes, and adjustments.

### Associated IXP Fields

| Role | IXP group | IXP field IDs / aliases | Normalized field |
| --- | --- | --- | --- |
| Reported current gross total | `Paystub` / `Paystub.Body` | `Total Gross earnings this period`, `Total Gross Earnings This Period` | `paystub.totalGrossEarningsThisPeriod` |
| Reported current net pay | `Paystub` / `Paystub.Body` | `Net pay`, `Net Pay` | `paystub.netPay` |
| Deduction row label, used to skip total rows | `Paystub > Deductions` / `Paystub > Deductions.Body` | `Deduction type`, `Type` | `paystubDeductions[].deductionType` |
| Current deduction amount per row | `Paystub > Deductions` / `Paystub > Deductions.Body` | `Deductions this period`, `Deduction this period`, `Current` | `paystubDeductions[].current` |
| Tax row label, used to skip total rows | `Paystub > Taxes` / `Paystub > Taxes.Body` | `Tax type`, `Type` | `paystubTaxes[].taxType` |
| Current tax amount per row | `Paystub > Taxes` / `Paystub > Taxes.Body` | `Tax this period`, `Current` | `paystubTaxes[].current` |
| Adjustment row label, used to skip total rows | `Paystub > Adjustments` / `Paystub > Adjustments.Body` | `Adjustment type`, `Type` | `paystubAdjustments[].adjustmentType` |
| Current adjustment amount per row | `Paystub > Adjustments` / `Paystub > Adjustments.Body` | `Adjustments this period`, `Adjustment this period`, `Current` | `paystubAdjustments[].current` |

Federal withholding, state withholding, and direct deposit rows are not used by this rule.

### Math Evaluation

1. Compute current component totals:

```text
total_deductions = abs(sum(paystubDeductions[].current for non-summary rows))
total_taxes = sum(abs(paystubTaxes[].current) for non-summary rows)
total_adjustments = abs(sum(paystubAdjustments[].current for non-summary rows))
```

2. Read:

```text
gross_current = paystub.totalGrossEarningsThisPeriod
net_current = paystub.netPay
```

3. The rule starts as failed. It is evaluated only when both `gross_current` and `net_current` are present.
4. Build the accepted current-period net candidates:

```text
gross_current - total_deductions
gross_current - total_deductions - total_taxes
gross_current - total_deductions + total_adjustments
gross_current - total_deductions - total_taxes + total_adjustments
```

5. Pass when any candidate satisfies:

```text
abs(candidate_net - net_current) < 0.01
```

6. Fail when gross or net pay is missing, or when none of the accepted formulas reconciles to reported net pay within tolerance.

Diagnostics pick the candidate closest to reported net pay and report:

```text
delta = net_current - closest_candidate_net
```

## `net_earnings_ytd_rule`

Purpose: validate that year-to-date net pay reconciles against year-to-date gross earnings and the extracted YTD deductions, taxes, and adjustments when any paystub YTD context exists.

### Associated IXP Fields

| Role | IXP group | IXP field IDs / aliases | Normalized field |
| --- | --- | --- | --- |
| Reported YTD gross total | `Paystub` / `Paystub.Body` | `Total Gross earnings Year to Date`, `Total Gross Earnings Year to Date`, `Total Gross Earnings YTD` | `paystub.totalGrossEarningsYtd` |
| Reported YTD net pay | `Paystub` / `Paystub.Body` | `Net pay ytd`, `Net Pay YTD` | `paystub.netPayYtd` |
| Earnings YTD presence check | `Paystub > Earnings` / `Paystub > Earnings.Body` | `Gross earnings YTD`, `Earnings YTD`, `YTD` | `paystubEarnings[].ytd` |
| Deduction row label, used to skip total rows | `Paystub > Deductions` / `Paystub > Deductions.Body` | `Deduction type`, `Type` | `paystubDeductions[].deductionType` |
| YTD deduction amount per row | `Paystub > Deductions` / `Paystub > Deductions.Body` | `Deductions YTD`, `Deduction YTD`, `YTD` | `paystubDeductions[].ytd` |
| Tax row label, used to skip total rows | `Paystub > Taxes` / `Paystub > Taxes.Body` | `Tax type`, `Type` | `paystubTaxes[].taxType` |
| YTD tax amount per row | `Paystub > Taxes` / `Paystub > Taxes.Body` | `Tax ytd`, `Tax YTD`, `YTD` | `paystubTaxes[].ytd` |
| Adjustment row label, used to skip total rows | `Paystub > Adjustments` / `Paystub > Adjustments.Body` | `Adjustment type`, `Type` | `paystubAdjustments[].adjustmentType` |
| YTD adjustment amount per row | `Paystub > Adjustments` / `Paystub > Adjustments.Body` | `Adjustments YTD`, `Adjustment YTD`, `YTD` | `paystubAdjustments[].ytd` |

Federal withholding, state withholding, and direct deposit rows are not used by this rule.

### YTD Context Gate

The rule passes by default only when no YTD context exists anywhere in the relevant paystub fields. YTD context exists when any of these are present:

```text
paystub.totalGrossEarningsYtd
paystub.netPayYtd
paystubEarnings[].ytd
paystubDeductions[].ytd
paystubTaxes[].ytd
paystubAdjustments[].ytd
```

### Math Evaluation

1. Compute YTD component totals:

```text
total_deductions_ytd = abs(sum(paystubDeductions[].ytd for non-summary rows))
total_taxes_ytd = sum(abs(paystubTaxes[].ytd) for non-summary rows)
total_adjustments_ytd = abs(sum(paystubAdjustments[].ytd for non-summary rows))
```

2. Read:

```text
gross_ytd = paystub.totalGrossEarningsYtd
net_ytd = paystub.netPayYtd
```

3. If no YTD context exists, the rule passes by default.
4. If YTD context exists, the rule starts as failed and is evaluated only when both `gross_ytd` and `net_ytd` are present.
5. Build the accepted YTD net candidates:

```text
gross_ytd - total_deductions_ytd
gross_ytd - total_deductions_ytd - total_taxes_ytd
gross_ytd - total_deductions_ytd + total_adjustments_ytd
gross_ytd - total_deductions_ytd - total_taxes_ytd + total_adjustments_ytd
```

6. Pass when any candidate satisfies:

```text
abs(candidate_net_ytd - net_ytd) < 0.01
```

7. Fail when YTD context exists but gross YTD or net YTD is missing, or when none of the accepted formulas reconciles to reported YTD net pay within tolerance.

Diagnostics pick the candidate closest to reported YTD net pay and report:

```text
delta = net_ytd - closest_candidate_net_ytd
```

## Output Rule Fields

The internal rule names are exposed in `businessRuleResults` as:

| Internal rule | Output field |
| --- | --- |
| `gross_earnings_period_rule` | `grossEarnings` |
| `gross_earnings_ytd_rule` | `grossEarningsYtd` |
| `net_earnings_rule` | `netEarnings` |
| `net_earnings_ytd_rule` | `netEarningsYtd` |
