#!/usr/bin/env bash
set -euo pipefail

DESTINATION="${1:-public/audio}"
mkdir -p "$DESTINATION"

download() {
  local filename="$1"
  local url="$2"
  local minimum_bytes="${3:-2048}"
  local output="$DESTINATION/$filename"
  local temporary="$output.part"

  echo "Descargando recurso de audio: $filename"
  curl --fail --location --retry 4 --retry-all-errors --retry-delay 2 \
    --connect-timeout 15 --max-time 180 --silent --show-error "$url" -o "$temporary"
  local size
  size=$(stat -c%s "$temporary")
  if [ "$size" -lt "$minimum_bytes" ]; then
    rm -f "$temporary"
    echo "El recurso $filename es demasiado pequeño ($size bytes)." >&2
    exit 1
  fi
  mv "$temporary" "$output"
  printf '%s %s bytes\n' "$filename" "$size"
}

download rain.ogg "https://upload.wikimedia.org/wikipedia/commons/3/3d/Rain.ogg"
download forest.ogg "https://upload.wikimedia.org/wikipedia/commons/7/75/Birdsong_mild_sunny_day.ogg" 900000
download birds.ogg "https://upload.wikimedia.org/wikipedia/commons/3/38/Birds_forest.ogg"
download footsteps.ogg "https://upload.wikimedia.org/wikipedia/commons/1/10/Forest_track.ogg"
download cafe.ogg "https://upload.wikimedia.org/wikipedia/commons/5/54/Cafe_ambiance.ogg"
download city.ogg "https://upload.wikimedia.org/wikipedia/commons/5/5d/Sunday_in_the_city_street_noise1.ogg"
download engine.ogg "https://upload.wikimedia.org/wikipedia/commons/9/98/Maserati_GranTurismo_S_Exhaust.ogg"
download engine_start.ogg "https://upload.wikimedia.org/wikipedia/commons/e/eb/Starting_a_car_and_driving.ogg"
echo "68fbf4f697ef7f846e9ace5acd183645328bedcb  $DESTINATION/engine_start.ogg" | sha1sum --check --status || {
  echo "El checksum de engine_start.ogg no coincide con Wikimedia Commons." >&2
  exit 1
}
download workshop.ogg "https://upload.wikimedia.org/wikipedia/commons/d/d2/Mowing_and_sawing_etc.ogg"
download door.ogg "https://upload.wikimedia.org/wikipedia/commons/7/74/Door_handle_creaking.ogg"
download water.ogg "https://upload.wikimedia.org/wikipedia/commons/2/26/Flowing-water-100019.ogg"
download factory.ogg "https://upload.wikimedia.org/wikipedia/commons/4/40/WWS_Conveyorbelt.ogg"
download plant_engine.ogg "https://upload.wikimedia.org/wikipedia/commons/3/31/WWS_H.C.rstedenginerunning.ogg"
download pots.ogg "https://upload.wikimedia.org/wikipedia/commons/e/e1/Metal_pot_and_lid_percu.ogg"
download cutlery.ogg "https://upload.wikimedia.org/wikipedia/commons/8/87/Cutlery_on_table.ogg"
download car_horn.wav "https://upload.wikimedia.org/wikipedia/commons/8/8c/Car_Horn.wav"
download coffee.ogg "https://upload.wikimedia.org/wikipedia/commons/d/d7/Espresso_machine.ogg"
download boiling.ogg "https://upload.wikimedia.org/wikipedia/commons/9/9c/Boiling_lentils.ogg"
download frying.ogg "https://upload.wikimedia.org/wikipedia/commons/4/4e/Frying_fries_going_in_and_out_of_oil.ogg"
download chopping.ogg "https://upload.wikimedia.org/wikipedia/commons/4/4f/Chopping_leeks.ogg"
download siren.ogg "https://upload.wikimedia.org/wikipedia/commons/a/ae/American_police_siren_i.ogg"
download alarm.ogg "https://upload.wikimedia.org/wikipedia/commons/8/81/Alarm_or_siren.ogg"
download medical.ogg "https://upload.wikimedia.org/wikipedia/commons/8/81/Heart_Monitor_Beep--freesound.org.oga"

echo "AUDIO_LIBRARY_READY=$DESTINATION"
du -h "$DESTINATION"/*
