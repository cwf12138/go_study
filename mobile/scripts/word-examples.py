"""Build the bundled English examples from the NLTK WordNet 3.0 zip."""
import json
import re
import sys
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
terms = {w["term"].lower() for file in (root/"internal/vocabdata/catalogs").glob("*.json")
         for w in json.loads(file.read_text(encoding="utf-8"))["words"]}
examples = {}
scores = {}
forms = {}
for word in sorted(terms):
    if len(word)<4 or not word.isalpha():
        continue
    # Only accept an inflected spelling when WordNet also names the base lemma.
    stem = word[:-1] if word.endswith("e") else word
    variants = [word+"s",stem+"ed",stem+"ing"]
    if word.endswith(("s","x","z","sh","ch")):
        variants.append(word+"es")
    if word.endswith("y"):
        variants += [word[:-1]+"ied", word[:-1]+"ies"]
    for variant in variants:
        forms.setdefault(variant,set()).add(word)
with zipfile.ZipFile(sys.argv[1]) as source:
    license_text = source.read("wordnet/LICENSE").decode().strip()
    for pos in ("verb", "noun", "adj", "adv"):
        for line in source.read("wordnet/data."+pos).decode().splitlines():
            data, _, gloss = line.partition(" | ")
            if not gloss or '"' not in gloss:
                continue
            fields = data.split()
            lemmas = {s.replace("_"," ").lower() for s in fields[4:4+2*int(fields[3],16):2]}
            for sentence in re.findall(r'"([^"]+)"', gloss):
                tokens = re.findall(r"[A-Za-z]+(?:'[a-z]+)?",sentence.lower())
                if not 4 <= len(tokens) <= 19 or re.search(r"[\[\]<>]|\.{3}|\b(?:sex|rape|naked|murder|suicide|negro|nigger|whore|fuck|shit)\w*\b",sentence,re.I):
                    continue
                matches = terms.intersection(tokens)
                for token in tokens:
                    matches.update(lemmas.intersection(forms.get(token,())))
                for term in matches:
                    score = (term in lemmas, bool(re.search(r"\b(?:is|are|be|was|were|will|can|have|had|has|I|he|she|they|we|you)\b",sentence,re.I)),term in tokens, -abs(len(tokens)-9))
                    if term not in scores or score>scores[term]:
                        scores[term]=score
                        examples[term]=[sentence[0].upper()+sentence[1:]+('' if sentence[-1] in '.!?' else '.')]
for row in (root/"mobile/scripts/bilingual.tsv").read_text(encoding="utf-8").splitlines():
    term, example, translation = row.split("\t")
    assert re.search(r"\b"+re.escape(term)+r"\b",example,re.I),term
    examples[term]=[example,translation]
out = root/"mobile/src/word-examples.js"
out.write_text("/* English usage excerpts from WordNet 3.0, with original bilingual examples.\n"+
               "\n".join(line.rstrip() for line in license_text.splitlines())+"\n*/\nwindow.DaynestWordExamples = "+
               json.dumps(examples, ensure_ascii=False, sort_keys=True, indent=1)+";\n",encoding="utf-8",newline="\n")
print(len(terms.intersection(examples)), "of", len(terms))
