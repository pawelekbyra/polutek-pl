"""19.0.3.0.1: na ryczałcie przeciętne wynagrodzenie z IV kw. obowiązuje przez rok kalendarzowy (nie luty-styczeń).

Dane reguł mają noupdate=1, więc daty i opisy istniejących rekordów przenosi migracja. Wartości liczbowych nie dotyka."""

from lxml import etree

from odoo import SUPERUSER_ID, api
from odoo.tools import file_path

RULES = {"rule_gus_wage_q4_2025_v1": "jdg_tax_rules_2026.xml", "rule_gus_wage_q4_2026_v1": "jdg_tax_rules_2027.xml"}
FIELDS = ["valid_from", "valid_to", "label", "source_note", "description"]


def migrate(cr, version):
    env = api.Environment(cr, SUPERUSER_ID, {})
    for xml_id, filename in RULES.items():
        tree = etree.parse(file_path("l10n_pl_jdg_ryczalt/data/%s" % filename))
        record = tree.xpath("//record[@id='%s']" % xml_id)
        rule = env.ref("l10n_pl_jdg_ryczalt.%s" % xml_id, raise_if_not_found=False)
        if not record or not rule:
            continue
        vals = {}
        for name in FIELDS:
            node = record[0].xpath("field[@name='%s']" % name)
            if node:
                vals[name] = node[0].text
        if rule.verified_on:  # u zweryfikowanej poprawiamy tylko daty; nazwa i notatki właściciela zostają
            vals = {k: v for k, v in vals.items() if k in ("valid_from", "valid_to")}
        rule.with_context(jdg_force_rule_edit=True).write(vals)
