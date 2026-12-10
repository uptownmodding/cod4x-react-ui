/* SPDX-License-Identifier: AGPL-3.0-or-later */
#include "cvar.h"
#include "filesystem.h"
#include "g_hud.h"
#include "g_shared.h"
#include "g_sv_shared.h"
#include "scr_vm.h"
#include "server.h"
#include "sys_main.h"
#include "uptown_react_ui.h"
#include "uptown_react_ui_protocol.h"

#define RH_SCENES 8
#define RH_SHADERS 16
#define RH_EVENT_FIELDS 8

extern int __cdecl G_MaterialIndex(const char *name);
extern qboolean Scr_CanFreeLocalizedConfigString(unsigned int index);

struct rh_shader {
    char name[64];
    int index;
};

struct rh_scene {
    char name[RH_NAME], file[MAX_OSPATH], events[MAX_OSPATH], accepted[MAX_OSPATH];
    int hud_slots, menu_slots, shaders;
    struct rh_shader shader[RH_SHADERS];
    struct rh_frame frame;
    qboolean announced;
};

struct rh_view {
    struct rh_scene *scene;
    struct rh_frame shown;
    game_hudelem_t *slot[RH_HUD];
    unsigned int last_action;
    int menu_initialized;
    qboolean announced;
};

static struct rh_scene scenes[RH_SCENES];
static struct rh_view views[MAX_CLIENTS];
static qboolean manual_view[MAX_CLIENTS];
static struct rh_scene *automatic_scene;
static qboolean automatic_checked;
static int scene_count;
static unsigned int next_poll;

static struct rh_scene *create_scene(const char *name, int hud_slots, int menu_slots, const char *shaders);
static int append_event(const struct rh_scene *scene, const char *line);

static qboolean lifecycle_event(const struct rh_scene *scene, const char *event, int player, const char *value)
{
    char line[128];
    Com_sprintf(line, sizeof(line), "E|%s|%d|=%s\n", event, player, rh_text(value) ? value : "");
    return append_event(scene, line) != 0;
}

static struct rh_scene *find_scene(const char *name)
{
    int i;
    for (i = 0; i < scene_count; ++i)
        if (!strcmp(scenes[i].name, name)) return &scenes[i];
    return NULL;
}

static int add_shader(struct rh_scene *scene, const char *name)
{
    struct rh_shader *shader;
    if (scene->shaders == RH_SHADERS || !*name || strlen(name) >= sizeof(scene->shader[0].name) ||
        strspn(name, "abcdefghijklmnopqrstuvwxyz0123456789_/-") != strlen(name))
        return 0;
    shader = &scene->shader[scene->shaders++];
    strcpy(shader->name, name);
    shader->index = G_MaterialIndex(name);
    return shader->index > 0;
}

static void path_for(char *path, const char *name, const char *extension)
{
    char relative[64], home[MAX_OSPATH];
    Cvar_DisplayableValueMT(Cvar_FindVar("fs_homepath"), home, sizeof(home));
    if (!*home) Cvar_DisplayableValueMT(Cvar_FindVar("fs_basepath"), home, sizeof(home));
    Com_sprintf(relative, sizeof(relative), "uptown-react-hud/%s.%s", name, extension);
    FS_BuildOSPathForThread(home, Cvar_GetVariantString("fs_game"), relative, path, 1);
}

static int material_index(const struct rh_scene *scene, const char *shader)
{
    int i;
    for (i = 0; i < scene->shaders; ++i)
        if (!strcmp(scene->shader[i].name, shader)) return scene->shader[i].index;
    return 0;
}

static void poll_scene(struct rh_scene *scene)
{
    struct rh_frame next;
    FILE *file = fopen(scene->file, "rb");
    int ok, i;
    if (!file) return;
    ok = rh_read_frame(file, &next, scene->frame.token, scene->hud_slots, scene->menu_slots);
    fclose(file);
    if (!ok) return;
    for (i = 0; i < scene->hud_slots; ++i) {
        struct rh_item *item = &next.hud[i];
        if (item->kind != 'I') continue;
        item->material = material_index(scene, item->value);
        if (!item->material) return;
    }
    scene->frame = next;
    file = fopen(scene->accepted, "wb");
    if (file) {
        fprintf(file, "%s\n", scene->frame.token);
        fclose(file);
    }
}

static void release_text(game_hudelem_t *hud)
{
    const unsigned int index = hud->elem.text;
    hud->elem.text = 0;
    if (index > 0 && index < MAX_LOCALIZEDSTRINGS && Scr_CanFreeLocalizedConfigString(index))
        SV_SetConfigstring(CS_LOCALIZEDSTRINGS + index, "");
}

static ucolor_t color_for(const struct rh_item *item, float alpha)
{
    ucolor_t color;
    color.rgba[0] = (byte)(item->color[0] * 255 + .5f);
    color.rgba[1] = (byte)(item->color[1] * 255 + .5f);
    color.rgba[2] = (byte)(item->color[2] * 255 + .5f);
    color.rgba[3] = (byte)(alpha * 255 + .5f);
    return color;
}

static void position_hud(game_hudelem_t *hud, int anchor, float x, float y)
{
    static const hudscrnalign_t screen_x[] = {HUDSCRNALIGN_LEFT, HUDSCRNALIGN_CENTER, HUDSCRNALIGN_RIGHT};
    static const hudscrnalign_t screen_y[] = {HUDSCRNALIGN_TOP, HUDSCRNALIGN_MIDDLE, HUDSCRNALIGN_BOTTOM};
    static const hudalign_t origin_x[] = {HUDALIGN_LEFT, HUDALIGN_CENTER, HUDALIGN_RIGHT};
    static const hudalign_t origin_y[] = {HUDALIGN_TOP, HUDALIGN_MIDDLE, HUDALIGN_BOTTOM};
    G_HudSetPosition(hud, x, y, screen_x[anchor % 3], screen_y[anchor / 3],
                     origin_x[anchor % 3], origin_y[anchor / 3]);
}

static void resize_hud(hudelem_t *hud, int width, int height, int duration)
{
    hud->fromWidth = hud->width;
    hud->fromHeight = hud->height;
    hud->scaleStartTime = level.time;
    hud->scaleTime = duration;
    hud->width = width;
    hud->height = height;
}

static void update_item(game_hudelem_t *hud, const struct rh_item *old, const struct rh_item *next)
{
    const int entering = old->kind != next->kind;
    const int anchor_changed = old->anchor != next->anchor;
    if (!next->kind) {
        ucolor_t hidden;
        hidden.i = hud->elem.color.rgba;
        hidden.rgba[3] = 0;
        G_HudSetFadingOverTime(hud, old->exit, hidden);
        return;
    }
    if (entering) {
        release_text(hud);
        HudElem_ClearTypeSettings(hud);
    }
    if (next->kind == 'T') {
        if (entering || strcmp(old->value, next->value)) {
            // G_HudSetText clears animation start fields too.
            release_text(hud);
            hud->elem.type = HE_TYPE_TEXT;
            hud->elem.text = G_LocalizedStringIndex(next->value);
        }
        G_HudSetFont(hud, next->scale, (fonttype_t)next->font);
    } else {
        hud->elem.type = HE_TYPE_MATERIAL;
        hud->elem.materialIndex = next->material;
        if (entering) {
            hud->elem.width = next->from_width;
            hud->elem.height = next->from_height;
        }
        if (entering || old->width != next->width || old->height != next->height)
            resize_hud(&hud->elem, next->width, next->height, next->resize);
    }
    if (entering) {
        position_hud(hud, next->anchor, next->from_x, next->from_y);
        G_HudSetColor(hud, color_for(next, next->from_alpha), (ucolor_t){.i = 0});
    }
    if (anchor_changed && !entering) {
        position_hud(hud, next->anchor, next->x, next->y);
        hud->elem.moveTime = 0;
    } else if (entering || old->x != next->x || old->y != next->y) {
        G_HudSetMovingOverTime(hud, next->move, next->x, next->y);
    }
    if (entering || memcmp(old->color, next->color, sizeof(old->color)))
        G_HudSetFadingOverTime(hud, next->fade, color_for(next, next->color[3]));
    hud->elem.sort = (float)next->sort;
}

static void menu_values(int player, const struct rh_scene *scene, const struct rh_frame *old,
                        const struct rh_frame *next, int initialize)
{
    char cmd[768] = "v";
    int i, used = 1, count = 0;
    for (i = 0; i < scene->menu_slots; ++i) {
        const char *value = next ? next->menu[i].value : "";
        if (!initialize && !strcmp(old->menu[i].value, value)) continue;
        used += Com_sprintf(cmd + used, sizeof(cmd) - used, " rh_%s_%d \"%s\"", scene->name, i, value);
        if (++count == 4) {
            SV_GameSendServerCommand(player, 1, cmd);
            used = 1;
            count = 0;
        }
    }
    if (count) SV_GameSendServerCommand(player, 1, cmd);
}

static void clear_view(int player, int reset_menu)
{
    struct rh_view *view = &views[player];
    int i;
    if (!view->scene) return;
    if (view->announced) lifecycle_event(view->scene, "player_detach", player, "");
    if (reset_menu && view->menu_initialized && svs.clients[player].state == CS_ACTIVE)
        menu_values(player, view->scene, &view->shown, NULL, 0);
    for (i = 0; i < view->scene->hud_slots; ++i) {
        game_hudelem_t *hud = view->slot[i];
        if (!hud || hud->elem.type == HE_TYPE_FREE || hud->clientNum != player) continue;
        release_text(hud);
        G_HudDestroy(hud);
    }
    memset(view, 0, sizeof(*view));
}

static void apply_view(int player)
{
    struct rh_view *view = &views[player];
    struct rh_scene *scene = view->scene;
    const struct rh_frame *frame;
    int i, complete = 1;
    if (!scene) return;
    frame = &scene->frame;
    if (!frame->token[0]) return;
    if (!strcmp(frame->token, view->shown.token)) {
        if (!view->announced && scene->announced)
            view->announced = lifecycle_event(scene, "player_attach", player, "");
        return;
    }
    for (i = 0; i < scene->hud_slots; ++i) {
        game_hudelem_t *hud = view->slot[i];
        const struct rh_item *previous = &view->shown.hud[i], *next = &frame->hud[i];
        if (!memcmp(previous, next, sizeof(*next))) continue;
        if (!hud && next->kind) {
            view->slot[i] = hud = HudElem_Alloc(player, 0);
            if (!hud) {
                complete = 0;
                continue;
            }
            hud->elem.flags = HUDDISPLAY_FOREGROUND | HUDDISPLAY_HIDEINMENU;
            hud->archived = 0;
        }
        if (hud) update_item(hud, previous, next);
        view->shown.hud[i] = *next;
    }
    menu_values(player, scene, &view->shown, frame, !view->menu_initialized);
    view->menu_initialized = 1;
    memcpy(view->shown.menu, frame->menu, sizeof(view->shown.menu));
    if (complete) {
        strcpy(view->shown.token, frame->token);
        if (!view->announced && scene->announced)
            view->announced = lifecycle_event(scene, "player_attach", player, "");
    }
}

void Uptown_ReactUI_Reset(void)
{
    // The engine owns destruction during map shutdown.
    memset(scenes, 0, sizeof(scenes));
    memset(views, 0, sizeof(views));
    memset(manual_view, 0, sizeof(manual_view));
    automatic_scene = NULL;
    automatic_checked = qfalse;
    scene_count = 0;
    next_poll = 0;
}

void Uptown_ReactUI_Disconnect(int player)
{
    if ((unsigned int)player < MAX_CLIENTS) {
        clear_view(player, 0);
        manual_view[player] = qfalse;
    }
}

void Uptown_ReactUI_Frame(void)
{
    int i;
    unsigned int now;
    if (sv.state != SS_GAME || !svs.clients) return;
    if (!automatic_checked) {
        char name[RH_NAME + 1], shaders[RH_SHADERS * 64 + 1];
        Cvar_DisplayableValueMT(Cvar_FindVar("react_ui_scene"), name, sizeof(name));
        automatic_checked = qtrue;
        if (rh_name(name)) {
            automatic_scene = find_scene(name);
            if (!automatic_scene) {
                Cvar_DisplayableValueMT(Cvar_FindVar("react_ui_shaders"), shaders, sizeof(shaders));
                automatic_scene = create_scene(name, RH_HUD, RH_MENU, shaders);
            }
        }
    }
    if (!scene_count) return;
    now = Sys_Milliseconds();
    if (next_poll && (int)(now - next_poll) < 0) return;
    next_poll = now + 200;
    for (i = 0; i < scene_count; ++i) {
        struct rh_scene *scene = &scenes[i];
        poll_scene(scene);
        if (!scene->announced && scene->frame.token[0])
            scene->announced = lifecycle_event(scene, "map_start", -1, Cvar_GetVariantString("mapname"));
    }
    // Text configstrings are global. Leave headroom on every active connection.
    for (i = 0; i < sv_maxclients->integer; ++i)
        if (svs.clients[i].state == CS_ACTIVE && svs.clients[i].netchan.remoteAddress.type != NA_BOT &&
            svs.clients[i].reliableSequence - svs.clients[i].reliableAcknowledge >= MAX_RELIABLE_COMMANDS / 2)
            return;
    for (i = 0; i < sv_maxclients->integer; ++i) {
        if (svs.clients[i].state != CS_ACTIVE) continue;
        if (!views[i].scene && !manual_view[i]) views[i].scene = automatic_scene;
        apply_view(i);
    }
}

static int player_number(scr_entref_t ref)
{
    gentity_t *player = VM_GetGEntityForEntRef(ref);
    return player && player->client && ref.entnum < MAX_CLIENTS ? ref.entnum : -1;
}

static struct rh_scene *create_scene(const char *name, int hud_slots, int menu_slots, const char *shaders)
{
    struct rh_scene *scene;
    if (scene_count == RH_SCENES || find_scene(name) || !rh_name(name) ||
        hud_slots < 0 || hud_slots > RH_HUD || menu_slots < 0 || menu_slots > RH_MENU) return NULL;
    scene = &scenes[scene_count];
    memset(scene, 0, sizeof(*scene));
    strcpy(scene->name, name);
    scene->hud_slots = hud_slots;
    scene->menu_slots = menu_slots;
    path_for(scene->file, scene->name, "frame");
    path_for(scene->events, scene->name, "events");
    path_for(scene->accepted, scene->name, "accepted");
    if (!scene->file[0] || !scene->events[0] || !scene->accepted[0] || !add_shader(scene, "white")) return NULL;
    while (*shaders) {
        char shader[64];
        size_t length = strcspn(shaders, ",");
        if (!length || length >= sizeof(shader)) return NULL;
        memcpy(shader, shaders, length);
        shader[length] = '\0';
        if (!add_shader(scene, shader)) return NULL;
        shaders += length;
        if (*shaders == ',') ++shaders;
    }
    ++scene_count;
    return scene;
}

static void define_scene(void)
{
    if (Scr_GetNumParam() != 4) {
        Scr_Error("uptownReactScene(name, hudSlots, menuSlots, shaders)");
        return;
    }
    Scr_AddBool(create_scene(Scr_GetString(0), Scr_GetInt(1), Scr_GetInt(2), Scr_GetString(3)) != NULL);
}

static void attach(scr_entref_t ref)
{
    const int player = player_number(ref);
    struct rh_scene *scene = Scr_GetNumParam() == 1 ? find_scene(Scr_GetString(0)) : NULL;
    if (player < 0 || !scene) {
        Scr_AddBool(qfalse);
        return;
    }
    if (views[player].scene != scene) {
        clear_view(player, 1);
        views[player].scene = scene;
    }
    manual_view[player] = qtrue;
    Scr_AddBool(qtrue);
}

static void detach(scr_entref_t ref)
{
    const int player = player_number(ref);
    if (player >= 0) {
        clear_view(player, 1);
        manual_view[player] = qtrue;
    }
}

static void revision(scr_entref_t ref)
{
    const int player = player_number(ref);
    Scr_AddString(player >= 0 ? views[player].shown.token : "");
}

static void element_id(scr_entref_t ref)
{
    const int player = player_number(ref);
    const int slot = Scr_GetNumParam() == 1 ? Scr_GetInt(0) : -1;
    game_hudelem_t *hud = player >= 0 && (unsigned int)slot < RH_HUD ? views[player].slot[slot] : NULL;
    Scr_AddInt(hud ? (int)(hud - g_hudelems) : -1);
}

static int append_event(const struct rh_scene *scene, const char *line)
{
    FILE *file = fopen(scene->events, "ab");
    int ok;
    if (!file) return 0;
    ok = fputs(line, file) >= 0;
    return fclose(file) == 0 && ok;
}

static void action(scr_entref_t ref)
{
    const int player = player_number(ref);
    const char *response = Scr_GetNumParam() == 1 ? Scr_GetString(0) : "";
    char line[48];
    struct rh_view *view;
    unsigned int now;
    int slot;
    if (player < 0 || strncmp(response, "rh_", 3)) {
        Scr_AddBool(qfalse);
        return;
    }
    view = &views[player];
    now = Sys_Milliseconds();
    if (!view->scene || !view->shown.token[0] ||
        !rh_integer(response + 3, 0, view->scene->menu_slots - 1, &slot) ||
        !view->shown.menu[slot].action || (view->last_action && now - view->last_action < 100)) {
        Scr_AddBool(qfalse);
        return;
    }
    view->last_action = now;
    Com_sprintf(line, sizeof(line), "%s|%d|%d\n", view->shown.token, slot, player);
    Scr_AddBool(append_event(view->scene, line) != 0);
}

static void emit(void)
{
    int player = -1;
    const unsigned int count = Scr_GetNumParam();
    char line[128];
    struct rh_scene *scene;
    const char *name, *value;
    if (count < 3 || count > 4) {
        Scr_Error("uptownReactEmit(scene, name, value[, playerSlot])");
        return;
    }
    scene = find_scene(Scr_GetString(0));
    name = Scr_GetString(1);
    value = Scr_GetString(2);
    if (count == 4) player = Scr_GetInt(3);
    if (!scene || !rh_name(name) || !rh_text(value) || player < -1 || player >= MAX_CLIENTS) {
        Scr_AddBool(qfalse);
        return;
    }
    Com_sprintf(line, sizeof(line), "E|%s|%d|=%s\n", name, player, value);
    Scr_AddBool(append_event(scene, line) != 0);
}

static int event_value(unsigned int param, char *value, size_t capacity)
{
    static const char digits[] = "0123456789abcdef";
    unsigned int i;
    int written;
    const unsigned char *string;
    vec3_t vector;
    float number;
    switch (Scr_GetType(param)) {
    case VAR_UNDEFINED:
        strcpy(value, "z");
        return 1;
    case VAR_STRING:
        string = (const unsigned char *)Scr_GetString(param);
        if (strlen((const char *)string) >= RH_TEXT) return 0;
        value[0] = 's';
        for (i = 0; string[i]; ++i) {
            value[1 + i * 2] = digits[string[i] >> 4];
            value[2 + i * 2] = digits[string[i] & 15];
        }
        value[1 + i * 2] = '\0';
        return 1;
    case VAR_INTEGER:
        written = snprintf(value, capacity, "n%d", Scr_GetInt(param));
        break;
    case VAR_FLOAT:
        number = Scr_GetFloat(param);
        if (!isfinite(number)) return 0;
        written = snprintf(value, capacity, "n%.9g", number);
        break;
    case VAR_VECTOR:
        Scr_GetVector(param, vector);
        if (!isfinite(vector[0]) || !isfinite(vector[1]) || !isfinite(vector[2])) return 0;
        written = snprintf(value, capacity, "v%.9g,%.9g,%.9g", vector[0], vector[1], vector[2]);
        break;
    default:
        return 0;
    }
    return written > 0 && (size_t)written < capacity;
}

static void emit_data(void)
{
    const unsigned int count = Scr_GetNumParam();
    const char *name, *keys[RH_EVENT_FIELDS];
    struct rh_scene *scene;
    unsigned int index, previous;
    char line[2048], value[RH_TEXT * 2];
    int player, used, size;
    if (count < 5 || count > 3 + RH_EVENT_FIELDS * 2 || count % 2 == 0) {
        Scr_Error("uptownReactEmitData(scene, event, playerSlot, key, value[, key, value ...])");
        return;
    }
    scene = find_scene(Scr_GetString(0));
    name = Scr_GetString(1);
    player = Scr_GetInt(2);
    if (!scene || !rh_name(name) || player < -1 || player >= MAX_CLIENTS) {
        Scr_AddBool(qfalse);
        return;
    }
    used = snprintf(line, sizeof(line), "D|%s|%d", name, player);
    for (index = 0; index < (count - 3) / 2; ++index) {
        const unsigned int param = 3 + index * 2;
        const char *key = Scr_GetString(param);
        if (!rh_name(key) || !event_value(param + 1, value, sizeof(value))) {
            Scr_AddBool(qfalse);
            return;
        }
        for (previous = 0; previous < index; ++previous) {
            if (!strcmp(key, keys[previous])) {
                Scr_AddBool(qfalse);
                return;
            }
        }
        keys[index] = key;
        size = snprintf(line + used, sizeof(line) - used, "|%s=%s", key, value);
        if (size < 0 || size >= (int)sizeof(line) - used - 1) {
            Scr_AddBool(qfalse);
            return;
        }
        used += size;
    }
    line[used++] = '\n';
    line[used] = '\0';
    Scr_AddBool(append_event(scene, line) != 0);
}

void Uptown_ReactUI_Register(void)
{
    Scr_AddFunction("uptownreactscene", define_scene, qfalse);
    Scr_AddFunction("uptownreactemit", emit, qfalse);
    Scr_AddFunction("uptownreactemitdata", emit_data, qfalse);
    Scr_AddMethod("uptownreactattach", attach, qfalse);
    Scr_AddMethod("uptownreactdetach", detach, qfalse);
    Scr_AddMethod("uptownreactrevision", revision, qfalse);
    Scr_AddMethod("uptownreactelementid", element_id, qfalse);
    Scr_AddMethod("uptownreactaction", action, qfalse);
}
