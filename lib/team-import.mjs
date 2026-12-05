function normalizedHeader(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function firstValue(columns, keys) {
  for (const key of keys) {
    const value = columns.get(key);
    if (value !== undefined) return value;
  }
  return "";
}

export function mapTeamImportRows(rows) {
  if (!rows.length) throw new Error("The worksheet contains no team rows.");
  return rows.map(({ rowNumber, values }) => {
    const columns = new Map(Object.entries(values).map(([key, value]) => [normalizedHeader(key), String(value || "").trim()]));
    const name = firstValue(columns, ["name", "teamname", "team"]);
    if (!name) throw new Error(`Row ${rowNumber}: Team name is required.`);

    const memberText = firstValue(columns, ["members", "teammembers", "participants"]);
    const members = memberText ? memberText.split(/[;\n\r|]+/).map((member) => member.trim()).filter(Boolean) : [];
    if (members.length > 6) throw new Error(`Row ${rowNumber}: Enter no more than 6 team members.`);

    const statusValue = firstValue(columns, ["status"]).toLowerCase();
    const status = ({
      "": "waiting",
      "upcoming": "waiting",
      "waiting": "waiting",
      "up next": "waiting",
      "be ready": "ready",
      "ready": "ready",
      "now": "live",
      "live": "live",
      "on track": "live",
      "done": "done",
      "finished": "done"
    })[statusValue];
    if (!status) throw new Error(`Row ${rowNumber}: Status must be waiting, live, or finished.`);

    const activeValue = firstValue(columns, ["active", "showondashboard"]).toLowerCase();
    let active = true;
    if (activeValue && ["false", "no", "0", "off", "hidden"].includes(activeValue)) active = false;
    else if (activeValue && !["true", "yes", "1", "on", "shown"].includes(activeValue)) {
      throw new Error(`Row ${rowNumber}: Show on dashboard must be yes/no or true/false.`);
    }

    return {
      rowNumber,
      team: {
        name,
        university: firstValue(columns, ["university", "institution"]),
        country: firstValue(columns, ["country"]),
        countryCode: firstValue(columns, ["countrycode"]),
        members,
        robot: firstValue(columns, ["robot", "robotname"]),
        blurb: firstValue(columns, ["description", "teamdescription", "blurb"]),
        photoUrl: firstValue(columns, ["photourl", "photolink", "teamphotourl", "imageurl", "photo", "image"]),
        videoUrl: firstValue(columns, ["videourl", "videolink", "teamvideourl", "youtubeurl", "youtube", "video"]),
        status,
        active
      }
    };
  });
}

export function teamIdentity(team) {
  return JSON.stringify([
    String(team.name || "").trim().toLowerCase(),
    String(team.university || "").trim().toLowerCase()
  ]);
}

export function mergeImportedTeams(currentTeams, rows, makeTeam, createId) {
  const prepared = [];
  const incomingKeys = new Set();
  for (const row of rows) {
    let team;
    try { team = makeTeam(row.team); }
    catch (error) { throw new Error(`Row ${row.rowNumber}: ${error.message}`); }
    const key = teamIdentity(team);
    if (incomingKeys.has(key)) {
      throw new Error(`Row ${row.rowNumber}: This team name and university appear more than once in the workbook.`);
    }
    incomingKeys.add(key);
    prepared.push({ rowNumber: row.rowNumber, key, team });
  }

  const nextTeams = [...currentTeams];
  const existing = new Map();
  nextTeams.forEach((team, index) => {
    const key = teamIdentity(team);
    existing.set(key, existing.has(key) ? -1 : index);
  });
  let created = 0;
  let updated = 0;

  for (const item of prepared) {
    const index = existing.get(item.key);
    if (index === -1) {
      throw new Error(`Row ${item.rowNumber}: More than one existing team matches this name and university.`);
    }
    if (index !== undefined) {
      item.team.id = nextTeams[index].id;
      nextTeams[index] = item.team;
      updated += 1;
    } else {
      item.team.id = createId();
      existing.set(item.key, nextTeams.length);
      nextTeams.push(item.team);
      created += 1;
    }
  }
  return { teams: nextTeams, created, updated };
}
