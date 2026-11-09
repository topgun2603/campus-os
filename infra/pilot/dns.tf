/*
 * campus-sites.<domain>, delegated from GoDaddy to Route 53.
 *
 * Every school's site is <slug>.campus-sites.<domain>, so it needs a wildcard
 * certificate, and Let's Encrypt only issues wildcards through a DNS
 * challenge. Delegating this one name lets certbot answer that challenge on its
 * own every 60 days. The rest of the domain stays at GoDaddy.
 */

resource "aws_route53_zone" "sites" {
  name    = "campus-sites.${var.domain}"
  comment = "School websites. Delegated from GoDaddy with four NS records."
}

resource "aws_route53_record" "sites_wildcard" {
  zone_id = aws_route53_zone.sites.zone_id
  name    = "*.campus-sites.${var.domain}"
  type    = "A"
  ttl     = 300
  records = [aws_eip.app.public_ip]
}

# Only Let's Encrypt may issue for school sites.
resource "aws_route53_record" "sites_caa" {
  zone_id = aws_route53_zone.sites.zone_id
  name    = "campus-sites.${var.domain}"
  type    = "CAA"
  ttl     = 3600
  records = ["0 issue \"letsencrypt.org\"", "0 issuewild \"letsencrypt.org\""]
}
