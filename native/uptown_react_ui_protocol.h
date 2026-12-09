/* SPDX-License-Identifier: AGPL-3.0-or-later */
#ifndef UPTOWN_REACT_UI_PROTOCOL_H
#define UPTOWN_REACT_UI_PROTOCOL_H

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define RH_HUD 8
#define RH_MENU 16
#define RH_TEXT 97
#define RH_NAME 17
#define RH_TOKEN 17

struct rh_item {
    char kind;
    char value[RH_TEXT];
    int anchor, font, sort, move, fade, resize, exit;
    int width, height, from_width, from_height, material;
    float x, y, from_x, from_y, scale, color[4], from_alpha;
};

struct rh_menu {
    char value[RH_TEXT];
    int action;
};

struct rh_frame {
    char token[RH_TOKEN];
    struct rh_item hud[RH_HUD];
    struct rh_menu menu[RH_MENU];
};

static int rh_name(const char *name)
{
    const char *rest = name;
    if (*rest < 'a' || *rest > 'z' || strlen(name) >= RH_NAME)
        return 0;
    return strspn(rest, "abcdefghijklmnopqrstuvwxyz0123456789_") == strlen(name);
}

static int rh_text(const char *value)
{
    const unsigned char *p = (const unsigned char *)value;
    if (strlen(value) >= RH_TEXT)
        return 0;
    for (; *p; ++p)
        if (*p < 32 || *p > 126 || strchr("\"\\|;", *p))
            return 0;
    return 1;
}

static int rh_integer(const char *s, int min, int max, int *out)
{
    char *end;
    long value;
    if (!*s || strspn(s + (*s == '-'), "0123456789") != strlen(s + (*s == '-')) ||
        strlen(s) > 6)
        return 0;
    value = strtol(s, &end, 10);
    if (*end || end == s || value < min || value > max)
        return 0;
    *out = (int)value;
    return 1;
}

static int rh_float(const char *s, float min, float max, float *out)
{
    char *end;
    float value;
    if (!*s || strlen(s) > 12 || strspn(s, "-.0123456789") != strlen(s))
        return 0;
    value = strtof(s, &end);
    if (end == s || *end || !isfinite(value) || value < min || value > max)
        return 0;
    *out = value;
    return 1;
}

static int rh_line(FILE *file, char *line, size_t capacity)
{
    char *newline;
    if (!fgets(line, capacity, file) || !(newline = strchr(line, '\n')))
        return 0;
    if (newline > line && newline[-1] == '\r')
        --newline;
    *newline = '\0';
    return 1;
}

static int rh_fields(char *line, char **fields, int capacity)
{
    int count = 0;
    do {
        if (count == capacity) return -1;
        fields[count++] = line;
        line = strchr(line, '|');
        if (line) *line++ = '\0';
    } while (line);
    return count;
}

static int rh_choice(const char *value, const char *const *choices, int count)
{
    int i;
    for (i = 0; i < count; ++i)
        if (!strcmp(value, choices[i]))
            return i;
    return -1;
}

static int rh_parse_item(char **f, struct rh_item *item)
{
    static const char *const anchors[] = {
        "top-left", "top-center", "top-right", "middle-left", "middle-center", "middle-right",
        "bottom-left", "bottom-center", "bottom-right"
    };
    static const char *const fonts[] = {"default", "bigfixed", "smallfixed", "objective"};
    int i;
    if ((strcmp(f[0], "T") && strcmp(f[0], "I")) || *f[23] != '=' || !rh_text(f[23] + 1))
        return 0;
    item->kind = *f[0];
    strcpy(item->value, f[23] + 1);
    item->anchor = rh_choice(f[4], anchors, 9);
    item->font = rh_choice(f[22], fonts, 4);
    if (item->anchor < 0 || item->font < 0)
        return 0;
    for (i = 0; i < 4; ++i)
        if (!rh_float(f[5 + i], 0, 1, &item->color[i]))
            return 0;
    return rh_float(f[2], -1920, 1920, &item->x) && rh_float(f[3], -1920, 1920, &item->y) &&
        rh_integer(f[9], -1024, 1024, &item->sort) && rh_integer(f[10], 0, 10000, &item->move) &&
        rh_integer(f[11], 0, 10000, &item->fade) && rh_integer(f[12], 0, 10000, &item->resize) &&
        rh_integer(f[13], 0, 10000, &item->exit) && rh_float(f[14], -1920, 1920, &item->from_x) &&
        rh_float(f[15], -1920, 1920, &item->from_y) && rh_float(f[16], 0, 1, &item->from_alpha) &&
        rh_integer(f[17], 1, 1024, &item->width) && rh_integer(f[18], 1, 1024, &item->height) &&
        rh_integer(f[19], 1, 1024, &item->from_width) && rh_integer(f[20], 1, 1024, &item->from_height) &&
        rh_float(f[21], 1.4f, 4.6f, &item->scale);
}

static int rh_read_frame(FILE *file, struct rh_frame *next, const char *previous,
                         int hud_slots, int menu_slots)
{
    char line[512], *f[24];
    int count, i, slot, parts;
    unsigned int menus = 0;
    if (!rh_line(file, line, sizeof(line)) || rh_fields(line, f, 3) != 3 ||
        strcmp(f[0], "RH1") || strlen(f[1]) != RH_TOKEN - 1 ||
        strspn(f[1], "0123456789abcdef") != RH_TOKEN - 1 || !strcmp(f[1], previous) ||
        !rh_integer(f[2], 0, hud_slots + menu_slots, &count))
        return 0;
    memset(next, 0, sizeof(*next));
    strcpy(next->token, f[1]);
    for (i = 0; i < count; ++i) {
        if (!rh_line(file, line, sizeof(line))) return 0;
        parts = rh_fields(line, f, 24);
        if (parts == 4 && !strcmp(f[0], "M")) {
            if (!rh_integer(f[1], 0, menu_slots - 1, &slot) || (menus & (1u << slot)) ||
                !rh_integer(f[2], 0, 1, &next->menu[slot].action) ||
                *f[3] != '=' || !rh_text(f[3] + 1))
                return 0;
            menus |= 1u << slot;
            strcpy(next->menu[slot].value, f[3] + 1);
        } else {
            if (parts != 24 || !rh_integer(f[1], 0, hud_slots - 1, &slot) ||
                next->hud[slot].kind || !rh_parse_item(f, &next->hud[slot]))
                return 0;
        }
    }
    return rh_line(file, line, sizeof(line)) && rh_fields(line, f, 2) == 2 &&
        !strcmp(f[0], "END") && !strcmp(f[1], next->token) && fgetc(file) == EOF && !ferror(file);
}

#endif
