"""19.0.3.0.3: opis limitu darowizn mówił o grupie zerowej i SD-Z2; widz to III grupa i zeznanie SD-3.

Dane reguł mają noupdate=1, więc opis istniejącego rekordu przenosi migracja. Zweryfikowanej przez właściciela nie rusza."""

from lxml import etree

from odoo import SUPERUSER_ID, api
from odoo.tools import file_path


def migrate(cr, version):
    env = api.Environment(cr, SUPERUSER_ID, {})
    rule = env.ref("l10n_pl_jdg_ryczalt.rule_donation_limit_v1", raise_if_not_found=False)
    if not rule or rule.verified_on:
        return
    tree = etree.parse(file_path("l10n_pl_jdg_ryczalt/data/jdg_tax_rules_2026.xml"))
    note = tree.xpath("//record[@id='rule_donation_limit_v1']/field[@name='source_note']")
    if note:
        rule.with_context(jdg_force_rule_edit=True).write({"source_note": note[0].text})
