# aion-ext-csv (`aion/csv@1.0.0`)

Official external AION `#EXT` module (ABI v1) for RFC 4180 CSV parsing, serialization, validation, and client file import/export.

## Functions
- `parse(text, delimiter?, normalize_headers?) -> list<map<str,str>>`
- `parse_bytes(data, delimiter?, normalize_headers?) -> list<map<str,str>>` (UTF-8 with Windows-1252 fallback)
- `stringify(rows, headers?, delimiter?, include_bom?) -> str` (BOM + CSV formula-injection neutralization)
- `validate_headers(text, required, delimiter?) -> @CsvHeaderCheck`
- `template(headers, sample_row?, delimiter?) -> str`
- `pick_and_parse(accept?, delimiter?, normalize_headers?) -> @CsvImportFile` (async)
- `download(filename, rows, headers?, delimiter?) -> bool`

## Usage
```aion
#EXT:csv = "aion/csv@1.0"
```
