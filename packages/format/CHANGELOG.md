# Changelog

Format versions follow `MAJOR.MINOR.PATCH`. Minor versions are additive: documents of an older
minor stay valid and are upgraded by `migrate()` (see `src/migrate.ts`).

## 1.1.0

IPAM: documentation of IP addresses and address ranges per network.

- `Network.addresses`: `IpAddress[]` (new `IpAddress` def: `id`, `address`, optional `deviceId`,
  `portId` (requires `deviceId`), `dnsName`, `status` (`active|reserved|dhcp|deprecated`, `x-*`),
  `description`, `extensions`).
- `Network.ranges`: `IpRange[]` (new `IpRange` def: `id`, `start`, `end`, `purpose`
  (`dhcp|static|reserved`, `x-*`), `description`, `extensions`).
- Semantic rules: `SEM001` also covers IPAM ids (unique across the document), `SEM002` also
  resolves `IpAddress.deviceId`/`portId`. New warnings `SEM109` (address or range outside its
  network, malformed or overlapping ranges) and `SEM110` (duplicate address, clash with a device
  management address, non-DHCP address inside a DHCP range). `SEM106` now compares IPv6
  management addresses canonically (RFC 5952).
- Migration step `1.0 -> 1.1.0` (only bumps `formatVersion`; no data changes).
- Library: `parseIp`, `normalizeIp`, `formatIp`, `ipVersion`, `parseCidr`, `ipInCidr`, `compareIp`,
  `cidrSize`, `nextFreeAddress` exported from `@netstack/format`.
- Examples bumped to 1.1.0; `homelab` and `campus` document IPAM.
- Planned for 1.2.0 (not part of 1.1): power modelling (`powerPorts`, `powerPortGroups`,
  `powerLinks`, `layers.power`, rules `SEM107`/`SEM108`). These names are reserved.

## 1.0.0

Initial release: devices with ports and port groups, physical and logical links, groups (sites,
buildings, racks...), networks/VLANs, views, extensions, semantic rules `SEM001`..`SEM106` and
`SEM201`.
