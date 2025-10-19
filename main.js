"use strict";

const { Plugin, parseYaml } = window.require("obsidian");

class FamilyTreePlugin extends Plugin {
	onload() {
		this.registerMarkdownCodeBlockProcessor("family-tree", (source, el) => {
			const container = el.createDiv({ cls: "family-tree-container" });
			let rawPeople;
			try {
				rawPeople = parseYaml(source) ?? [];
			} catch (error) {
				renderError(container, `Errore di parsing YAML: ${error.message}`);
				return;
			}

			if (!Array.isArray(rawPeople)) {
				renderError(
					container,
					`Il blocco \`family-tree\` deve contenere una lista YAML di persone.`
				);
				return;
			}

			const { roots, warnings } = buildTree(rawPeople);

			if (warnings.length) {
				const warningBox = container.createDiv({ cls: "family-tree-warnings" });
				warnings.forEach((message) => {
					warningBox.createEl("p", { text: message });
				});
			}

			if (!roots.length) {
				renderError(
					container,
					"Nessuna persona radice trovata. Assicurati di specificare almeno un membro senza genitori oppure con genitori mancanti."
				);
				return;
			}

			const scroll = container.createDiv({ cls: "family-tree-scroll" });
			scroll.appendChild(renderTree(roots));
		});

		this.addCommand({
			id: "insert-family-tree-template",
			name: "Inserisci modello di albero genealogico",
			editorCallback: (editor) => {
				if (!editor) {
					return;
				}

				const template = String.raw`\`\`\`family-tree
- id: capostipite
  name: Mario Rossi
  born: 1940
  died: 2010
  spouses:
    - Maria Verdi
  children:
    - figlio1
    - figlia1
- id: figlio1
  name: Luca Rossi
  born: 1968
  parents:
    - capostipite
  spouses:
    - Anna Bianchi
  children:
    - nipote1
- id: figlia1
  name: Elisa Rossi
  born: 1970
  parents:
    - capostipite
- id: nipote1
  name: Sofia Rossi
  born: 1998
  parents:
    - figlio1
\`\`\`

`;
				editor.replaceSelection(template);
			},
		});
	}
}

module.exports = FamilyTreePlugin;

function renderError(container, message) {
	container.createDiv({ cls: "family-tree-error", text: message });
}

function buildTree(rawPeople) {
	const warnings = [];
	const peopleMap = new Map();

	rawPeople.forEach((entry, index) => {
		if (!entry || typeof entry !== "object") {
			warnings.push(
				`La voce ${index + 1} non è un oggetto valido ed è stata ignorata.`
			);
			return;
		}

		const person = normalizePerson(entry, index, warnings);

		if (peopleMap.has(person.id)) {
			warnings.push(
				`ID duplicato "${person.id}" nella voce ${index + 1}. L'elemento è stato ignorato.`
			);
			return;
		}

		peopleMap.set(person.id, person);
	});

	peopleMap.forEach((person) => {
		person.children = [];
	});

	peopleMap.forEach((person) => {
		if (person.parents.length) {
			person.parents.forEach((parentId) => {
				if (!peopleMap.has(parentId)) {
					warnings.push(
						`Il genitore "${parentId}" indicato per "${person.name}" non è stato trovato.`
					);
				}
			});
			const existingParent = person.parents.find((parentId) =>
				peopleMap.has(parentId)
			);
			person._displayParent = existingParent;
		} else {
			person._displayParent = null;
		}
	});

	peopleMap.forEach((person) => {
		if (person._displayParent) {
			const parent = peopleMap.get(person._displayParent);
			parent.children.push(person);
		}
	});

	peopleMap.forEach((person) => {
		person.children.sort((a, b) => a.order - b.order);
	});

	const roots = [];
	peopleMap.forEach((person) => {
		if (!person._displayParent) {
			roots.push(person);
		}
	});

	roots.sort((a, b) => a.order - b.order);

	return { roots, warnings };
}

function renderTree(roots) {
	const ul = document.createElement("ul");
	ul.classList.add("family-tree-level", "family-tree-root");

	roots.forEach((root) => {
		ul.appendChild(renderNode(root, new Set()));
	});

	return ul;
}

function renderNode(person, stack) {
	const li = document.createElement("li");

	if (stack.has(person.id)) {
		const loop = document.createElement("div");
		loop.classList.add("family-node", "family-node-loop");
		loop.textContent = `${person.name} (loop genealogico)`;
		li.appendChild(loop);
		return li;
	}

	stack.add(person.id);

	const card = document.createElement("div");
	card.classList.add("family-node");

	if (person.gender) {
		const normalizedGender = normalizeGender(person.gender);
		if (normalizedGender) {
			card.classList.add(`family-node-${normalizedGender}`);
		}
	}

	const nameEl = document.createElement("div");
	nameEl.classList.add("family-name");
	nameEl.textContent = person.name;
	card.appendChild(nameEl);

	if (person.born || person.died) {
		const lifespan = document.createElement("div");
		lifespan.classList.add("family-lifespan");
		const birth = person.born ? String(person.born) : "?";
		const death = person.died ? String(person.died) : "";
		lifespan.textContent = death ? `${birth} – ${death}` : birth;
		card.appendChild(lifespan);
	}

	if (person.spouses.length) {
		const spouses = document.createElement("div");
		spouses.classList.add("family-spouses");
		spouses.textContent = `Coniuge: ${person.spouses.join(", ")}`;
		card.appendChild(spouses);
	}

	if (person.notes) {
		const notes = document.createElement("div");
		notes.classList.add("family-notes");
		notes.textContent = person.notes;
		card.appendChild(notes);
	}

	li.appendChild(card);

	if (person.children.length) {
		const childrenUl = document.createElement("ul");
		childrenUl.classList.add("family-tree-level");
		person.children.forEach((child) => {
			childrenUl.appendChild(renderNode(child, stack));
		});
		li.appendChild(childrenUl);
	}

	stack.delete(person.id);
	return li;
}

function normalizePerson(entry, index, warnings) {
	const name =
		entry.name && typeof entry.name === "string"
			? entry.name.trim()
			: undefined;
	const generatedId = entry.id ? String(entry.id).trim() : slugify(name);
	const id = generatedId || `persona-${index + 1}`;

	if (!name) {
		warnings.push(
			`La voce ${index + 1} non ha un campo "name". Verrà usato l'ID "${id}".`
		);
	}

	const parents = toStringArray(entry.parents);
	const spouses = toStringArray(entry.spouses);
	const notes =
		entry.notes && typeof entry.notes === "string"
			? entry.notes.trim()
			: undefined;

	return {
		id,
		order: index,
		name: name || id,
		born: valueToString(entry.born),
		died: valueToString(entry.died),
		gender: entry.gender,
		spouses,
		parents,
		notes,
		children: [],
	};
}

function toStringArray(value) {
	if (!value) {
		return [];
	}

	if (Array.isArray(value)) {
		return value
			.map((item) => valueToString(item))
			.filter((item) => !!item);
	}

	return String(value)
		.split(",")
		.map((item) => item.trim())
		.filter((item) => !!item);
}

function valueToString(value) {
	if (value === null || value === undefined) {
		return undefined;
	}
	return String(value).trim();
}

function slugify(value) {
	if (!value) {
		return "";
	}
	return value
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

function normalizeGender(value) {
	const normalized = String(value).trim().toLowerCase();
	if (["m", "male", "man", "maschio"].includes(normalized)) {
		return "male";
	}
	if (["f", "female", "woman", "femmina", "donna"].includes(normalized)) {
		return "female";
	}
	return null;
}
