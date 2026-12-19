const pluginId = '07d86795-01f2-4d22-b174-cdc6056c3e7c';

// Which optional form sections are visible for each rule type.
const ruleSections = {
    default: ['addAllSection'],
    tag: ['tagSection', 'prevalenceSection', 'precedenceSection'],
    genre: ['genreSection', 'prevalenceSection', 'precedenceSection'],
    studio: ['studioSection', 'prevalenceSection', 'precedenceSection'],
    currentDate: ['currentDateSection', 'prevalenceSection', 'precedenceSection']
};

const allSections = ['tagSection', 'genreSection', 'studioSection', 'currentDateSection', 'prevalenceSection', 'precedenceSection', 'addAllSection'];

const cleanDate = str => String(str).split('T')[0];

function fillSelect(select, items) {
    const fragment = document.createDocumentFragment();
    for (const item of items) {
        const option = document.createElement('option');
        option.value = item.value;
        option.textContent = item.text;
        fragment.appendChild(option);
    }
    select.innerHTML = '';
    select.appendChild(fragment);
}

function onRequestError(err) {
    console.error('[LocalIntros] request failed', err);
    if (err instanceof Response) {
        // processErrorResponse hides the loading spinner itself.
        Dashboard.processErrorResponse(err);
    } else {
        Dashboard.hideLoadingMsg();
        Dashboard.alert(String(err));
    }
}

// A missing path makes the controller throw FileNotFoundException (404) and an empty
// one ArgumentException (400); the stock dialog only shows the status. Other 400s
// have different causes, so they keep the stock handling.
function onActionError(err, localPath) {
    const pathError = err instanceof Response
        && (err.status === 404 || (err.status === 400 && !localPath));
    if (pathError) {
        console.error('[LocalIntros] request failed', err);
        Dashboard.hideLoadingMsg();
        // An object (not a string) gets a dialog instead of a toast that fades away.
        Dashboard.alert({
            title: 'Local Source',
            message: localPath ? 'Local Source path not found: ' + localPath : 'Enter a Local Source path first.'
        });
    } else {
        onRequestError(err);
    }
}

function postAction(action) {
    return ApiClient.ajax({ type: 'POST', url: ApiClient.getUrl('LocalIntros/' + action) });
}

// The dashboard calls this once per page element it creates; a cached view that
// is shown again only receives another viewshow, so listeners are bound once.
export default function (view) {
    const $ = selector => view.querySelector(selector);
    const form = $('#configForm');

    // Rules are edited in memory and the whole object is written back on save, so
    // nothing may be saved until it holds the stored config. Otherwise a failed or
    // unfinished load would overwrite the saved settings with blank defaults.
    let config = null;
    function setLoaded(value) {
        // Queried each time so the rule table's remove buttons are included.
        for (const button of form.querySelectorAll('button')) {
            button.disabled = !value;
        }
    }

    function getIntroName(id) {
        const video = config.DetectedLocalVideos.find(v => v.ItemId === id);
        return video ? video.Name : 'Unknown';
    }

    function toggleSections() {
        const visible = ruleSections[$('#ruleSelection').value] || [];
        for (const id of allSections) {
            $('#' + id).style.display = visible.includes(id) ? '' : 'none';
        }
    }

    function createCell(text) {
        const cell = document.createElement('td');
        cell.className = 'detailTableBodyCell';
        cell.textContent = text;
        return cell;
    }

    function renderRules() {
        const specialRule = (list, type, getName) => list.map(rule => ({
            label: type + ': ' + getName(rule),
            introId: rule.IntroId,
            precedence: rule.Precedence,
            prevalence: rule.Prevalence,
            remove: () => list.splice(list.indexOf(rule), 1)
        }));

        const defaults = config.DefaultLocalVideos.map(introId => ({
            label: 'Default',
            introId,
            precedence: 0,
            prevalence: 0,
            remove: () => config.DefaultLocalVideos.splice(config.DefaultLocalVideos.indexOf(introId), 1)
        }));

        // Higher precedence first; default rules always come last.
        const rules = [
            ...specialRule(config.TagIntros, 'Tag', r => r.TagName),
            ...specialRule(config.GenreIntros, 'Genre', r => r.GenreName),
            ...specialRule(config.StudioIntros, 'Studio', r => r.StudioName),
            ...specialRule(config.CurrentDateIntros, 'Current Date', r => cleanDate(r.DateStart) + ' - ' + cleanDate(r.DateEnd))
        ].sort((a, b) => b.precedence - a.precedence).concat(defaults);

        const fragment = document.createDocumentFragment();
        for (const rule of rules) {
            const row = document.createElement('tr');
            row.className = 'detailTableBodyRow detailTableBodyRow-shaded';
            row.appendChild(createCell(rule.label));
            row.appendChild(createCell(getIntroName(rule.introId)));
            row.appendChild(createCell(rule.precedence));
            row.appendChild(createCell(rule.prevalence));

            // The is option upgrades native customized built-ins; the attribute keeps
            // the polyfill and [is="emby-button"] CSS selectors working.
            const button = document.createElement('button', { is: 'emby-button' });
            button.setAttribute('is', 'emby-button');
            // Inside the form a button defaults to submit, which would save the config.
            button.type = 'button';
            button.className = 'raised button-submit block emby-button';
            button.textContent = '-';
            button.title = 'Remove';
            button.addEventListener('click', () => {
                // A reload may be in flight; its result would replace this edit anyway.
                if (!config) {
                    return;
                }
                rule.remove();
                renderRules();
            });
            const cell = createCell('');
            cell.appendChild(button);
            row.appendChild(cell);

            fragment.appendChild(row);
        }
        const body = $('#ruleTable');
        body.innerHTML = '';
        body.appendChild(fragment);
    }

    function readFormFields() {
        config.Local = $('#local').value;
        config.IntrosForMoviesOnly = $('#introsForMoviesOnly').checked;
    }

    function saveChanges() {
        readFormFields();
        return ApiClient.updatePluginConfiguration(pluginId, config);
    }

    function loadPage() {
        setLoaded(false);
        config = null;
        Dashboard.showLoadingMsg();

        // Tags have no canonical list without scanning every item, so they are typed in.
        const userId = ApiClient.getCurrentUserId();
        return Promise.all([
            // Only the dropdowns need these; a failure must not lock the whole page.
            ApiClient.getGenres(userId).catch(err => {
                console.error('[LocalIntros] loading genres failed', err);
                return { Items: [] };
            }),
            ApiClient.getStudios(userId).catch(err => {
                console.error('[LocalIntros] loading studios failed', err);
                return { Items: [] };
            }),
            ApiClient.getPluginConfiguration(pluginId)
        ]).then(([genres, studios, pluginConfig]) => {
            config = pluginConfig;

            $('#introsForMoviesOnly').checked = !!config.IntrosForMoviesOnly;
            $('#local').value = config.Local || '';

            fillSelect($('#videoSelection'), config.DetectedLocalVideos.map(v => ({ value: v.ItemId, text: v.Name })));
            fillSelect($('#genreSelection'), genres.Items.map(g => ({ value: g.Name, text: g.Name })));
            fillSelect($('#studioSelection'), studios.Items.map(s => ({ value: s.Name, text: s.Name })));

            toggleSections();
            renderRules();

            setLoaded(true);
            Dashboard.hideLoadingMsg();
        });
    }

    // Saves the form, runs a server action that rewrites the config, then reloads.
    // Set for the whole save + actions + reload, so a second run (e.g. from a
    // confirm dialog opened before the buttons were disabled) cannot overlap.
    let busy = false;

    function runAction(...actions) {
        if (!config || busy) {
            return;
        }
        busy = true;

        setLoaded(false);
        Dashboard.showLoadingMsg();

        // Captured now: a viewshow during the actions resets config to null.
        const localPath = $('#local').value;

        saveChanges().then(() => {
            let chain = Promise.resolve();
            for (const action of actions) {
                chain = chain.then(() => postAction(action));
            }
            // The edits are saved, so reload either way to show what the server now has.
            return chain
                .catch(err => onActionError(err, localPath))
                .then(loadPage)
                .catch(onRequestError);
        }, err => {
            // Nothing reached the server: keep the unsaved edits so they can be retried.
            onRequestError(err);
            setLoaded(true);
        }).finally(() => {
            busy = false;
        });
    }

    function addRule() {
        const ruleType = $('#ruleSelection').value;
        const introId = $('#videoSelection').value;
        if (!introId) {
            Dashboard.alert('Load and select an intro video first.');
            return;
        }

        if (ruleType === 'default') {
            if (!config.DefaultLocalVideos.includes(introId)) {
                config.DefaultLocalVideos.push(introId);
            }
            renderRules();
            return;
        }

        const rule = {
            IntroId: introId,
            Precedence: Math.max(1, parseInt($('#rulePrecedence').value, 10) || 1),
            Prevalence: Math.max(1, parseInt($('#rulePrevalence').value, 10) || 1)
        };

        switch (ruleType) {
            case 'tag': {
                const tagName = $('#tagSelection').value.trim();
                if (!tagName) {
                    Dashboard.alert('Enter a tag name.');
                    return;
                }
                config.TagIntros.push({ ...rule, TagName: tagName });
                break;
            }
            case 'genre': {
                const genreName = $('#genreSelection').value;
                if (!genreName) {
                    Dashboard.alert('Select a genre.');
                    return;
                }
                config.GenreIntros.push({ ...rule, GenreName: genreName });
                break;
            }
            case 'studio': {
                const studioName = $('#studioSelection').value;
                if (!studioName) {
                    Dashboard.alert('Select a studio.');
                    return;
                }
                config.StudioIntros.push({ ...rule, StudioName: studioName });
                break;
            }
            case 'currentDate': {
                const dateStart = $('#currentDateStart').value;
                const dateEnd = $('#currentDateEnd').value;
                if (!dateStart || !dateEnd) {
                    Dashboard.alert('Select both a start and an end date.');
                    return;
                }
                if (dateStart > dateEnd) {
                    Dashboard.alert('The start date must not be after the end date.');
                    return;
                }
                // A bare date deserializes to midnight at the start of that day, which would
                // make the rule stop matching as the end day begins. Send the last tick of
                // the day (no offset, so the server reads it as local time) to include it.
                config.CurrentDateIntros.push({ ...rule, DateStart: dateStart, DateEnd: dateEnd + 'T23:59:59.9999999' });
                break;
            }
            default:
                return;
        }
        renderRules();
    }

    view.addEventListener('viewshow', () => {
        loadPage().catch(onRequestError);
    });

    $('#ruleSelection').addEventListener('change', toggleSections);

    $('#loadVideosBtn').addEventListener('click', () => runAction('LoadIntros'));

    // Clearing empties the library, so the following LoadIntros erases every rule.
    $('#clearVideosBtn').addEventListener('click', () => {
        Dashboard.confirm('This removes all intro videos from the library and deletes every configured rule. Continue?', 'Clean Intros', confirmed => {
            if (confirmed) {
                runAction('ClearIntros', 'LoadIntros');
            }
        });
    });

    $('#addAllBtn').addEventListener('click', () => {
        if (!config) {
            return;
        }
        for (const video of config.DetectedLocalVideos) {
            if (!config.DefaultLocalVideos.includes(video.ItemId)) {
                config.DefaultLocalVideos.push(video.ItemId);
            }
        }
        renderRules();
    });

    $('#addRuleBtn').addEventListener('click', () => {
        if (config) {
            addRule();
        }
    });

    form.addEventListener('submit', e => {
        e.preventDefault();

        if (!config) {
            return;
        }

        Dashboard.showLoadingMsg();
        saveChanges().then(Dashboard.processPluginConfigurationUpdateResult).catch(onRequestError);
    });
}
