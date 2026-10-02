import re

with open('server/src/db/seed.ts', 'r') as f:
    content = f.read()

# Make all equipment available initially
content = content.replace("await db.insert(equipment).values(equipmentData);", "await db.insert(equipment).values(equipmentData.map(e => ({ ...e, status: e.status === 'rented' ? 'available' : e.status })));")

# Update equipment back to rented after rentals
content = content.replace("await db.insert(rentals).values(rentalsData);", "await db.insert(rentals).values(rentalsData);\n\n  // Obnoveni statusu u zarizeni v pronajmu po vytvoreni rentals\n  await db.execute(sql`UPDATE equipment SET status = 'rented' FROM rentals WHERE rentals.equipment_id = equipment.id AND rentals.status = 'active'`);")

with open('server/src/db/seed.ts', 'w') as f:
    f.write(content)
